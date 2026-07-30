#!/usr/bin/env bash
# 服务器上就地部署:构建镜像 → 打回滚标签 → 换容器 → 等健康检查 → 清理。
#
# 为什么单独成一个脚本、而且要后台跑:
#   CI 用一条 SSH 长连接驱动整个部署,而首次构建要 19 分钟。我们真踩过——一次跑满
#   19 分钟的构建被 `Can't assign requested address` 掐死(镜像其实已经构建完了,
#   但 buildkit 客户端随 SSH 一起没了)。所以 workflow 用 setsid nohup 把这个脚本
#   丢到后台,再另开连接轮询 .deploy-status;网络抖一下不影响构建。
#
# 手动跑也可以(比如排查):
#   cd /opt/opentv && DEPLOY_SHA=manual bash docker/deploy.sh
set -uo pipefail

cd "$(dirname "$0")/.."

DEPLOY_SHA="${DEPLOY_SHA:-manual}"
SHORT_SHA="$(printf '%.12s' "$DEPLOY_SHA")"
STATUS_FILE=".deploy-status"

rm -f "$STATUS_FILE"
# 不管怎么退出(包括中途 set -e 式失败)都把退出码留下,轮询方靠它判断成败
trap 'echo $? > "$STATUS_FILE"' EXIT

say() { echo "── $* ──"; }

say "部署 $DEPLOY_SHA  $(date '+%F %T')"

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
# 容器 entrypoint 会先跑 prisma migrate deploy 再起服务
docker compose up -d app || exit 1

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
# 回滚标签只留最近 5 个:每个镜像约 4.3GB,系统盘只有 40G
docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' opentv-app \
  | grep -v ':local ' | sort -k2 -r | tail -n +6 | cut -d' ' -f1 \
  | xargs -r -n1 docker rmi -f 2>/dev/null || true
# 悬空层 + 一周前的构建缓存(近期缓存要留着,下次构建靠它跳过 npm ci 和 apt)
docker image prune -f >/dev/null
docker builder prune -f --filter until=168h >/dev/null

docker compose ps --format '{{.Service}} {{.Status}}'
df -h / | tail -1
say "完成 $(date '+%F %T')"
exit 0
