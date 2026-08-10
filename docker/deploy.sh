#!/usr/bin/env bash
# 服务器上就地部署:构建镜像 → 打回滚标签 → 换容器 → 等健康检查 → 清理。
#
# 为什么单独成一个脚本、而且要后台跑:
#   CI 用一条 SSH 长连接驱动整个部署,而首次构建要 19 分钟。我们真踩过——一次跑满
#   19 分钟的构建被 `Can't assign requested address` 掐死(镜像其实已经构建完了,
#   但 buildkit 客户端随 SSH 一起没了)。所以 workflow 用 setsid nohup 把这个脚本
#   丢到后台 —— **构建的命不挂在那条 SSH 上**,连接怎么抖都不影响它。
#   CI 那边另开一条常驻连接 `tail -F deploy.log` 跟日志,读到末尾的 __DEPLOY_DONE__
#   哨兵行就收工(2026-08-10 从「每 10 秒轮询两次」改过来的:那样一次部署最多 420 次
#   SSH 登录,把云上「异常登录」告警刷到 153 条,真有人进来反而看不见了)。
#   那条跟日志的连接断了也不要紧,CI 会补问一次 .deploy-status。
#
# 手动跑也可以(比如排查):
#   cd /opt/opentv && DEPLOY_SHA=manual bash docker/deploy.sh
set -uo pipefail

cd "$(dirname "$0")/.."

DEPLOY_SHA="${DEPLOY_SHA:-manual}"
SHORT_SHA="$(printf '%.12s' "$DEPLOY_SHA")"
STATUS_FILE=".deploy-status"

rm -f "$STATUS_FILE"
# 不管怎么退出(包括中途 set -e 式失败)都留下退出码。**两个地方都要留**:
#   · $STATUS_FILE —— 人工上服务器查时用;
#   · 日志末尾的 __DEPLOY_DONE__ 哨兵行 —— CI 那边一条常驻 `tail -F` 读到它就收工,
#     所以一次部署只需要**一次** SSH 登录。以前是每 10 秒轮询两次(35 分钟最多 420 次),
#     把云上「异常登录」告警刷到 153 条,真有人进来反而看不见了。
# ⚠️ $? 必须**第一句**取,后面任何命令都会把它冲掉。
trap 'rc=$?; echo $rc > "$STATUS_FILE"; echo "__DEPLOY_DONE__ exit=$rc"' EXIT

say() { echo "── $* ──"; }

say "部署 $DEPLOY_SHA  $(date '+%F %T')"

say "从飞书同步配置"
# 线上配置的唯一事实来源是飞书表格:改配置只要改表格,下次部署自动生效,不用 ssh 上来改 .env。
# 服务器上没装 node(也不该为了一个脚本装),借一个 node 镜像跑完就扔。
# --user 是必须的:不加会让 .env 变成 root 所有,之后 ubuntu 用户改不动。
if [ -f .feishu.env ]; then
  # 复用 .env 里配的 node 镜像(带引号,得剥掉);没配就用官方名,daemon 层已配镜像源
  NODE_IMG=$(sed -n 's/^NODE_IMAGE=["'\'']\{0,1\}\([^"'\'']*\).*/\1/p' .env 2>/dev/null | head -1)
  cp .env .env.bak.deploy 2>/dev/null || true
  if docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/w" -w /w \
       "${NODE_IMG:-node:22-bookworm-slim}" node scripts/feishu-env.mjs pull --write; then
    echo "✓ .env 已按表格更新"
  else
    # 拉取失败(飞书挂了、网络不通、或表格缺必填项)不该拦住部署:
    # 脚本本身会在缺必填项时拒绝写盘,所以这里保留的一定是上一份能跑的配置。
    echo "!! 从飞书拉取失败,保留服务器上原有的 .env 继续部署"
    [ -f .env.bak.deploy ] && cp .env.bak.deploy .env
  fi
else
  echo "· 没有 .feishu.env,跳过(用服务器上现有的 .env)"
fi

# 启用了 web profile(Caddy)就必须有域名,否则 Caddy 起来也不知道给谁签证书。
# compose 里不能用 ${SITE_DOMAIN:?} 强制——那会让整份文件插值失败,连 up -d app 都跑不了。
if grep -qE '^COMPOSE_PROFILES=.*web' .env 2>/dev/null; then
  if ! grep -qE '^SITE_DOMAIN=["'\'']?[^"'\''[:space:]]+' .env 2>/dev/null; then
    echo "✗ .env 里启用了 COMPOSE_PROFILES=web,但没设 SITE_DOMAIN。去飞书表格补上再部署。"
    exit 1
  fi
  echo "· 已启用 web profile(Caddy),域名 $(sed -n 's/^SITE_DOMAIN=["'\'']\{0,1\}\([^"'\'']*\).*/\1/p' .env | head -1)"
fi

say "构建镜像"
# 先在旧容器还跑着的情况下构建(乐观路径:零停机)。
# 4GB 机器上 next build 峰值约 2.6GB(实测可用内存最低点 961MB),够但不宽裕;
# 万一 OOM 就停掉 app 腾内存重试一次。
if ! docker compose build app; then
  echo "!! 构建失败(大概率内存不够),停掉 app 腾内存重试"
  docker compose stop app
  if ! docker compose build app; then
    echo "!! 重试仍失败,把旧容器拉回来,不让站点一直躺着"
    docker compose up -d app
    exit 1
  fi
fi

# 打上 commit 标签留着回滚(只是加个标签,不占额外空间)
if [ "$SHORT_SHA" != "manual" ]; then
  docker tag opentv-app:local "opentv-app:$SHORT_SHA" && echo "已打标签 opentv-app:$SHORT_SHA"
fi

say "切到新版本"
# 容器 entrypoint 会先跑 prisma migrate deploy 再起服务。
# 不带服务名 = 连 caddy 也一起拉起(前提是 .env 里设了 COMPOSE_PROFILES=web);
# 没启用 web profile 时它不存在,这行的效果和 `up -d app` 一样。
docker compose up -d || exit 1

say "等健康检查转绿(最多 150 秒)"
for i in $(seq 1 50); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q app)" 2>/dev/null || echo starting)
  if [ "$status" = "healthy" ]; then
    echo "✓ healthy(第 $((i * 3)) 秒)"
    break
  fi
  if [ "$i" = "50" ]; then
    echo "✗ 150 秒内没转绿(状态=$status),日志如下"
    docker compose logs --tail=80 app
    exit 1
  fi
  sleep 3
done

say "清理"
# 回滚标签只留最近 2 个(当前 + 上一版)。每个镜像 4.27GB 且几乎不共享层,
# 之前留 5 个直接把 40G 的盘吃到 79%——实际也只会回滚到上一版。
docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' opentv-app \
  | grep -v ':local ' | sort -k2 -r | tail -n +3 | cut -d' ' -f1 \
  | xargs -r -n1 docker rmi -f 2>/dev/null || true
docker image prune -f >/dev/null

# 构建缓存按**大小**封顶,而不是按时间。按时间(until=48h)在我们这种一天推几次的节奏下
# 等于没清:实测一天就攒到 16.69GB,而全是当天的、一条都不满 48 小时。
# 保留 8GB 足够留住 npm ci / apt / Chrome 这几个大层(它们才是省时间的关键),
# 多出来的按 LRU 丢掉。
docker builder prune -f --keep-storage 8GB >/dev/null

# 兜底:清完还超过 85% 就把构建缓存全丢掉。下次构建会退化成冷构建(约 19 分钟),
# 但磁盘满会让构建直接报 `input/output error`,那更难查(本机上踩过两次)。
used=$(df --output=pcent / | tail -1 | tr -dc '0-9')
if [ "${used:-0}" -gt 85 ]; then
  echo "!! 磁盘用到 ${used}%,清空全部构建缓存(下次构建会变慢)"
  docker builder prune -af >/dev/null
fi

docker compose ps --format '{{.Service}} {{.Status}}'
df -h / | tail -1
say "完成 $(date '+%F %T')"
exit 0
