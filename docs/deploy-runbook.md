# 上线操作手册(腾讯云 4c4g / Ubuntu)

照着从上往下敲。每一步都给了「怎么确认这步成了」——不确认就往下走,出问题会很难定位。

目标形态:

```
你 merge dev → main
      ↓
GitHub Actions:先跑检查(prisma validate / typecheck / lint / test)
      ↓ 检查过了才继续
rsync 把这份代码同步到服务器 → SSH 进去 docker compose build + up -d
                                (容器启动时自动跑数据库迁移)
```

两条原则,后面每一步都建立在它们之上:

- **构建在服务器上做**。原来是 runner 构建好镜像推腾讯云 TCR、服务器只 pull,听起来更
  专业,实测首次部署 **26 分钟**:构建本身早完了,时间全花在「GHA 缓存导出 339 秒」+
  「runner 在墙外往国内仓库推 ~1.5GB」上。服务器就地构建:Docker 层缓存留在本机,
  代码增量只有几十 KB,零跨境传输。代价是构建期间占服务器 CPU/内存,可能几分钟不可用。
- **本机永远不构建镜像**。Mac 是 arm64、服务器是 x86,跨架构构建要走 QEMU:实测 `npm ci`
  从 24 秒变 200 多秒,构建缓存能涨到 18GB(已经因此撞过一次 `input/output error`)。

---

## 阶段 0 · 手上要有的东西

| 东西 | 值 |
| --- | --- |
| 服务器 | `111.231.166.169`,Ubuntu,4 核 4G,系统盘 40G |
| 登录方式 | 腾讯云控制台设的 root 密码或密钥;下面统一写 `ubuntu@`,你若是 root 就换成 `root@` |
| 本机 | 已装 Docker Desktop;代码在 main 分支 |

---

## 阶段 1 · 服务器打底(只做一次)

```bash
ssh ubuntu@111.231.166.169
```

### 1.1 装 Docker

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 rsync
sudo systemctl enable --now docker
sudo usermod -aG docker $USER && newgrp docker
```

`rsync` 是必须的 —— CI 靠它把代码同步上来。

**确认**:

```bash
docker version | head -3        # 有 Client/Server 版本
docker compose version          # 有 v2.x
rsync --version | head -1
```

> `docker compose version` 说找不到命令的话,用官方脚本装:
> `curl -fsSL https://get.docker.com | sudo sh`

### 1.2 配 Docker 镜像源(**别跳过,跳过就卡死**)

国内机器直连 Docker Hub 拉不动。实测这台机器:

| 目标 | 结果 |
| --- | --- |
| `registry-1.docker.io`(Docker Hub) | 超时 |
| `mirror.ccs.tencentyun.com`(腾讯云自家镜像) | **200 / 0.07 秒** |
| `docker.1ms.run`(第三方加速) | 通,但拉层时极慢 —— 拉 `postgres:16` 十分钟没下来 |

腾讯云机器就用腾讯自家的镜像源(走内网、免费、不计流量):

```bash
sudo mkdir -p /etc/docker
sudo tee /etc/docker/daemon.json >/dev/null <<'EOF'
{
  "registry-mirrors": ["https://mirror.ccs.tencentyun.com"],
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "3" }
}
EOF
sudo systemctl restart docker
```

(顺手把日志限了大小:默认不限,跑久了容器日志能把系统盘吃穿。)

**确认**:

```bash
docker info | grep -A2 "Registry Mirrors"    # 列出腾讯云那条
time docker pull postgres:16                 # 实测 37 秒
```

⚠️ `mirror.ccs.tencentyun.com` **只能作为 daemon 的 registry-mirror**,不能当镜像名前缀用
(`mirror.ccs.tencentyun.com/library/postgres:16` 是拉不到的)。配好之后镜像名就写官方的
`postgres:16` / `redis:7-alpine` / `node:22-bookworm-slim`,daemon 会自动走镜像源。

### 1.3 加 2G swap(保险)

合成峰值约 2.6G,平时够;swap 是给突发留的后路。

先看有没有——**腾讯云的 Ubuntu 镜像通常自带一块 swap**:

```bash
swapon --show      # 有输出就说明已经有了,下面这段可以跳过
```

要加的话:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**确认**:`free -h` 的 Swap 一行有值(自带 + 新加会叠加,比如 2G + 2G ≈ 3.9Gi)。

两个正常现象,别被吓到:

- 再跑一次 `fallocate` 会报 **`Text file busy`** —— 因为文件已经作为 swap 在用了。
  这说明第一次**已经成功**,别重复跑。
- `free -h` 的 `Mem: total` 是 **3.6Gi 而不是 4.0** —— 内核与固件占掉约 0.4G,正常。
  按 3.6G 算账:基线 0.5G + 合成峰值 2.1G(并发 2)= 2.6G,**余量约 1.0G**。
  以后渲染时觉得机器吃紧,就把 `REMOTION_CONCURRENCY` 降到 1(峰值 1.5G,余量回到 1.6G)。

⚠️ 如果 `tee -a` 重复跑过,`grep swap /etc/fstab` 会看到多行 `/swapfile` —— 删到只剩一行,
否则重启时对同一个文件 swapon 两次会报错。

### 1.4 建部署目录

```bash
sudo mkdir -p /opt/opentv && sudo chown $USER:$USER /opt/opentv
```

### 1.5 放行端口(容易漏!)

腾讯云控制台 → 你的实例 → 入站规则:**TCP 3000**,来源「全部 IPv4 地址」,策略「允许」。

> 入口名字按机型不同:**轻量应用服务器**叫「**防火墙**」,标准云服务器 **CVM** 叫「**安全组**」,
> 是同一件事。填法都是:应用类型`自定义` / 协议`TCP` / 端口`3000` / 策略`允许`。

三条别踩:

- **只放 3000,别放 5432 / 6379**。Postgres 和 Redis 在 compose 里没有对宿主机暴露端口
  (只在容器内网互通),数据库本来就不该露在公网。
- 上了域名 + HTTPS(阶段 5)之后**把 3000 这条删掉**,只留 80/443。
- 想更稳:测试期把「来源」改成你自己的公网 IP(`curl ifconfig.me` 查),验完再放开。
  不过注册有邀请码门禁,直接放开也可以接受。

---

## 阶段 2 · 把配置送上服务器

线上配置的**唯一事实来源是飞书表格**:以后改配置只要改表格,下次部署自动生效,不用 ssh 上来改 `.env`。
服务器上要放两个文件(都不进 git,也都在 rsync 的排除名单里,放上去就一直在):

| 文件 | 作用 |
| --- | --- |
| `.feishu.env` | 三行飞书凭证,部署时靠它去读表格 |
| `.env` | 由表格生成。第一次要你手动送一份(表格还没成为真相时的引导),之后每次部署自动覆盖 |

**在本机**(项目根目录)执行:

```bash
scp .env        ubuntu@111.231.166.169:/opt/opentv/.env
scp .feishu.env ubuntu@111.231.166.169:/opt/opentv/.feishu.env
ssh ubuntu@111.231.166.169 'chmod 600 /opt/opentv/.feishu.env'
```

**飞书同步是怎么跑的**:部署脚本在构建前借一个 node 镜像跑完就扔
(`docker run --rm --user $(id -u):$(id -g) ... node scripts/feishu-env.mjs pull --write`)——
服务器上不用装 node。`--user` 不能省,不加会让 `.env` 变成 root 所有,之后你自己改不动。

拉取失败(飞书挂了/网络不通/表格缺必填项)**不会拦住部署**,而是保留服务器上原有的
`.env` 继续跑。脚本本身在缺必填项时会拒绝写盘(`REQUIRED_KEYS`),所以保留下来的
一定是上一份能跑的配置。

`.env` 里这几项现在必须是线上的值:

```dotenv
BETTER_AUTH_URL="http://111.231.166.169:3000"   # 已改好
APT_MIRROR="mirrors.tencentyun.com"             # 已改好
REMOTION_CONCURRENCY="2"                        # 已改好
POSTGRES_PASSWORD="换成一串强密码"                # ← 上服务器后改
```

再加三行,让镜像名走官方(daemon 层已经配了腾讯云镜像源,不需要第三方加速前缀):

```dotenv
POSTGRES_IMAGE="postgres:16"
REDIS_IMAGE="redis:7-alpine"
NODE_IMAGE="node:22-bookworm-slim"
```

`DATABASE_URL` / `REDIS_URL` **不用改** —— compose 会用容器网络里的 `db` / `redis` 覆盖它们。

⚠️ **本地 `.env` 和线上不是一回事。** 本地开发(`npm run dev`)用本地那份,线上那份由表格生成。
`BETTER_AUTH_URL` 就必然不同(本地 `http://localhost:3000`、线上是公网地址),
所以 `env:push` **默认跳过** `BETTER_AUTH_URL` / `DATABASE_URL` / `REDIS_URL` 三项 ——
否则本地跑一次 push 就会把线上地址覆盖成 localhost,线上登录立刻报 `Invalid origin`。
真要改线上的这三项,就直接在表格里改。

第一次把服务器 `.env` 灌进表格时,**以服务器为准**反着推一次最稳:

```bash
ssh ubuntu@111.231.166.169 'cd /opt/opentv && docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/w" -w /w node:22-bookworm-slim node scripts/feishu-env.mjs push --dry'
```

看清楚差异再把 `--dry` 换成 `--write`。(我第一次是从本机推的,结果把 `POSTGRES_PASSWORD`
抄错了 4 个字符——那个值一错,应用就连不上数据库。以服务器为准就不会有这种事。)

**在服务器上**改一处:

```bash
cd /opt/opentv
nano .env       # 把 POSTGRES_PASSWORD 改成强密码
```

⚠️ `POSTGRES_PASSWORD` **只在数据卷第一次初始化时生效**。等 `db` 容器跑起来之后再改这一行,
数据库里的密码不会跟着变,应用反而连不上。所以务必在第一次 `up -d` **之前**改好。

`APP_IMAGE` 不用填(留空即就地构建的 `opentv-app:local`),它只在回滚时临时用 —— 见阶段 4.3。

---

## 阶段 3 · 配 GitHub Secrets

CI 要做两件事:在 runner 上跑检查,然后 SSH 到服务器同步代码 + 构建。
所以只需要 SSH 相关的 Secrets,不需要任何镜像仓库凭证。

### 3.1 给 CI 单独生成一把 SSH 密钥

别把你自己的私钥给 CI。**本机**执行:

```bash
ssh-keygen -t ed25519 -C "opentv-ci" -f ~/.ssh/opentv_ci -N ""
ssh-copy-id -i ~/.ssh/opentv_ci.pub ubuntu@111.231.166.169
ssh -i ~/.ssh/opentv_ci ubuntu@111.231.166.169 "echo CI 密钥可用"   # 确认
cat ~/.ssh/opentv_ci        # 全文(含 BEGIN/END 两行)贴进下面的 SSH_KEY
```

### 3.2 填 Secrets

仓库 → Settings → Secrets and variables → Actions → New repository secret:

| 名字 | 值 |
| --- | --- |
| `SSH_HOST` | `111.231.166.169` |
| `SSH_USER` | `ubuntu`(或 `root`) |
| `SSH_KEY` | `~/.ssh/opentv_ci` 的**全文** |
| `DEPLOY_DIR` | `/opt/opentv` |
| `SSH_PORT` | 可选,默认 22 |

> 早先版本还要 `REGISTRY` / `REGISTRY_USERNAME` / `REGISTRY_PASSWORD` / `IMAGE_NAME`
> 四个镜像仓库 Secret。改成服务器就地构建后它们没用了,可以删掉(留着也无害)。

---

## 阶段 4 · 第一次上线(让 CI 干)

```bash
git checkout main
git merge dev
git push
```

去仓库 **Actions** 页看 `ci`:

1. **检查** —— runner 上跑 `prisma validate` / `typecheck` / `lint` / `test`,约 2-3 分钟。
   任何一项红了就**不会**部署(这就是它存在的意义:坏代码到不了线上)。
2. **部署** —— rsync 同步代码到服务器(首次约 33MB,之后只传变化的几十 KB)→ SSH 进去
   把 `docker/deploy.sh` **丢到后台**跑,再另开连接轮询它的退出码。
   脚本做的事:`docker compose build app` → 打回滚标签 → `up -d app` →
   **等健康检查转绿**(150 秒不绿就打印容器日志并判失败)→ 清理旧镜像和构建缓存。

   为什么要后台跑 + 轮询,而不是在一条 SSH 会话里跑完:首次构建 19 分钟,而我们
   **真被 `Can't assign requested address` 掐死过一次**(镜像其实已经构建完了,
   但 buildkit 客户端随 SSH 一起没了)。现在网络抖一下不影响构建,轮询会自己重连。

首次冷构建**实测 18 分 57 秒**(两次 `npm ci` + apt + 下 Chrome headless shell);
之后有 Docker 层缓存,通常只重跑 `next build` 那一层,**3-6 分钟**。
构建期间实测**可用内存最低点 961MB**(3.6G 机器)—— 够,但别同时跑视频合成。

数据库迁移在容器启动时自动跑(entrypoint 里先 `prisma migrate deploy` 再起服务),不用手动执行。

**确认**:

```bash
ssh ubuntu@111.231.166.169 'cd /opt/opentv && docker compose ps'
# 三个服务都 Up,app 带 (healthy)
curl -s -o /dev/null -w "%{http_code}\n" http://111.231.166.169:3000/    # 200
```

浏览器打开 `http://111.231.166.169:3000` —— 落地页出来就成了。

> **CI 挂了怎么办**:「检查」步失败就是代码本身的问题,看日志哪一项红了;
> 「部署」步失败多半是 `SSH_KEY` 少贴了 BEGIN/END 行,或服务器 `/opt/opentv/.env`
> 还没放(见阶段 2)。构建被 OOM 打断的话 workflow 会自动停掉 app 再重试一次。

### 4.1 注册第一个账号(有个坑)

注册要邮箱验证码,而 Resend 现在用的是**沙箱发件地址**,它**只能发到你自己 Resend 账号的邮箱**。
所以:**第一个账号就用你 Resend 账号的邮箱注册**,邀请码用 `.env` 里 `INVITE_CODES` 的值。

想让别人也能注册 → Resend 后台验证一个你自己的域名,然后把 `.env` 的
`EMAIL_FROM` 改成 `OpenTV <noreply@你的域名>`。

### 4.2 填 AI 密钥

登录后到「设置 → AI 服务」把 Evolink 的 key 填进去(线上不再从 .env 读密钥)。
填完点「测试连通」,弹「连通正常」才算好。

### 4.3 以后的每次上线与回滚

上线就三行:`git checkout main && git merge dev && git push`。

**回滚**:每次部署 CI 都会给构建出来的镜像额外打一个 `opentv-app:<commit前12位>` 标签
(最近 5 个会留着),所以退回上一版不用重新构建,几秒就好:

```bash
ssh ubuntu@111.231.166.169
cd /opt/opentv
docker images opentv-app                                  # 看有哪些可回滚的标签
APP_IMAGE=opentv-app:abc123def456 docker compose up -d app # 换成你要的那个标签
```

命令行上的环境变量优先于 `.env`,所以不用改文件。**注意**:回滚只换代码,
**不会回退数据库迁移** —— 如果这次上线带了破坏性的 schema 变更,回滚前先想清楚。

想彻底回到旧代码,就在 git 上 `git revert` 再推一次 main,让 CI 正常走一遍。

<details>
<summary>万一你必须在本机构建(不推荐,展开看代价)</summary>

代价(实测):Mac 是 arm64、服务器是 x86,`--platform linux/amd64` 会走 QEMU 模拟,
`npm ci` 约 200 秒/次(共两次),整体 20-30 分钟;构建缓存能涨到 18GB 左右。
开始前先确认 Mac 至少有 **25GB 空闲**,否则会在 `COPY --from=deps` 这类大拷贝步骤上报
`input/output error`(那不是代码问题,是磁盘满)。撞上了就
`docker builder prune -af && docker image prune -af`,必要时重启 Docker Desktop
让 `Docker.raw` 收缩。

</details>

---

## 阶段 5 · 上域名 + HTTPS

### 5.0 先备案,这是硬门槛(中国大陆服务器)

**没备案就别往下做。** 腾讯云官方原文:托管于中国境内服务器的网站需完成备案,
**「不论设置哪个端口都能被监测到」** —— 判定依据是「域名 + 境内服务器」,
换个非标端口绕不过去。未备案的域名访问会被拦截,Caddy 走 80 端口申请证书也会一直失败。

- 入口:腾讯云控制台搜「备案」,免费代办,一般 1-20 个工作日
- 需要:主体证件(个人身份证 / 企业营业执照),且服务器满足最短购买时长
- `.fans` **可以备案** —— 工信部已批复 ZDNS 为该顶级域的注册管理机构,
  各云厂商的可备案后缀清单里有它

备案期间继续用 `http://IP:3000` 访问,不受影响 —— 但**别把服务停掉**,审核会打开站点看。

已经替你做好的两件配套事:

- **网站名称和首页对得上**:备案填 `OpenTV-灵感画布`,首页 `<title>` 和页脚都已改成同一个名字。
  审核会核对备案信息与首页,对不上是常见驳回理由。
- **备案号展示位**:大陆要求备案号必须在首页展示并链到工信部。批下来之后在飞书表格里填
  `ICP_LICENSE="沪ICP备2026XXXXXX号-1"`(换成你实际拿到的),页脚自动出现并链到
  `beian.miit.gov.cn`。这个值是**服务端读取**的,改它不用重新构建,重启容器就生效。

命名踩过的坑,记一下免得下次重来:**别用「影视 / 视频 / 视听 / 直播 / 传媒 / 电视」**——
个人备案用这些词会被要求出示《信息网络传播视听节目许可证》(个人拿不到)。
也**别把宣传语当名称**(「把想法做成成片」这种动词短语),「网站名称不得使用广告宣传语」
是常见驳回理由。名词短语最稳。

### 5.1 要不要装 nginx?

| 情况 | 要不要反代 |
| --- | --- |
| 现在这样直连 `http://IP:3000` | **不用**。Next 自己听 3000,装 nginx 只是多一层 |
| 要上域名 + HTTPS | **要一层**,推荐 **Caddy**——证书自动申请和续期 |
| 80 端口还要给别的服务用 / 你已经很熟 nginx | 用 nginx 也行,但有四处必须改,见「方案 B」 |

反代**不解决**性能问题:Next 自己就能扛住这点流量,瓶颈在渲染的内存,不在 HTTP 层。
它解决的是三件事:HTTPS、隐藏 3000 端口、以后想加别的服务时能共用 80/443。

### 5.2 方案 A(推荐):Caddy —— 已经配好了,备案通过后三步切换

Caddy 已经作为一个 **compose service** 写在仓库里了(`docker-compose.yml` 的 `caddy` +
`docker/Caddyfile`),但挂在 `profiles: ["web"]` 下面,**默认不启动**。备案通过后:

**第 1 步:安全组放行 80 / 443**(腾讯云控制台,和之前放行 3000 一样)。
先别急着收掉 3000 —— 等 HTTPS 确认能用了再收,不然出问题就没有后路了。

**第 2 步:在飞书表格里加/改这几行**(线上配置的唯一事实来源就是那张表):

| key | value |
| --- | --- |
| `COMPOSE_PROFILES` | `web` |
| `SITE_DOMAIN` | `opentv.fans` |
| `ACME_EMAIL` | 你的邮箱(证书过期提醒,可留空) |
| `BETTER_AUTH_URL` | `https://opentv.fans` ← **必须改** |

> ⚠️ `BETTER_AUTH_URL` 是登录的可信来源白名单。不改的话从新域名登录会被判
> `Invalid origin` 直接 403(这个坑在本地验证时踩过一次)。

**第 3 步:触发一次部署**

```bash
git commit --allow-empty -m "chore: 启用域名 + HTTPS" && git push
```

部署脚本会自动拉表格生成新 `.env`,发现 `COMPOSE_PROFILES=web` 就把 Caddy 一起拉起来
(还会先检查 `SITE_DOMAIN` 有没有填,没填直接报错退出,不会起一个签不到证书的 Caddy)。

**确认**:

```bash
curl -sI https://opentv.fans | head -3          # 200,且是 https
curl -sI http://opentv.fans | grep -i location  # 自动跳 https
curl -sI https://www.opentv.fans | grep -i location  # 301 到裸域
ssh ubuntu@111.231.166.169 'cd /opt/opentv && docker compose logs --tail=30 caddy'
```

第一次签证书要几十秒。日志里出现 `certificate obtained successfully` 就成了。

**都正常之后再把安全组里的 3000 删掉**,只留 80/443。

几个已经替你处理好的细节:

- **证书持久化**:`caddydata` 卷。不持久化的话每次重建容器都重新签发,
  很快撞上 Let's Encrypt 的频率限制(每周 5 次/域名)
- **`X-Forwarded-Proto` / `X-Forwarded-Host`**:better-auth 判断 origin、Next 生成绝对 URL 都要用
- **上传体积上限 200MB**:默认值太小,传视频素材会直接失败
- **www 301 到裸域**:两个 origin 会让登录 cookie 分裂

### 5.3 方案 B:用 nginx 的话

nginx 的默认值对**这个**应用有四处不合适,不改会出「看起来像 bug 其实是代理」的毛病:

| 默认行为 | 会出什么问题 | 怎么改 |
| --- | --- | --- |
| `proxy_buffering on` | Agent 对话是流式(SSE)的,nginx 会攒着不发 → 界面像卡死,最后一口气全吐出来 | `proxy_buffering off;` |
| `proxy_read_timeout 60s` | 生视频/合成动辄几分钟(路由 maxDuration 到 1200s)→ 504 | 调到 `1200s` |
| `client_max_body_size 1m` | 上传图片/视频素材直接 413 | 调到 `200m` |
| 不传 `X-Forwarded-Proto` | better-auth 认成 http,cookie 不打 `secure` | 显式转发 |

完整配置(先用 certbot 拿证书:`sudo apt install -y certbot python3-certbot-nginx`
然后 `sudo certbot --nginx -d 你的域名.com`,它会自动改写下面的 ssl 部分并配好续期):

```nginx
server {
    listen 443 ssl http2;
    server_name 你的域名.com;

    # certbot 会自动填这两行
    ssl_certificate     /etc/letsencrypt/live/你的域名.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/你的域名.com/privkey.pem;

    # 上传素材:默认 1m 会让上传直接 413
    client_max_body_size 200m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;   # 少了这行 cookie 不会带 secure
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        "upgrade";

        # Agent 对话是流式的:开着缓冲会让消息攒到最后一次性吐出来
        proxy_buffering off;
        proxy_cache off;

        # 生视频/合成很慢,给足超时(和路由的 maxDuration 对齐)
        proxy_read_timeout 1200s;
        proxy_send_timeout 1200s;
    }
}

server {
    listen 80;
    server_name 你的域名.com;
    return 301 https://$host$request_uri;
}
```

改完 `sudo nginx -t && sudo systemctl reload nginx`,同样别忘了把 `.env` 的
`BETTER_AUTH_URL` 改成 `https://你的域名.com` 再 `docker compose up -d app`。

> Caddy 之所以省事,正是因为上面这四条它默认就是对的(不激进缓冲、自动转发
> `X-Forwarded-*`、超时宽松),证书也不用你管。

---

## 阶段 6 · 日常运维

```bash
cd /opt/opentv

docker compose ps                    # 看状态
docker compose logs -f app           # 看日志
docker compose logs --tail=100 app   # 看最近 100 行

# 备份数据库(建议加个 crontab 每天跑)
docker compose exec db pg_dump -U postgres opentv > backup-$(date +%F).sql

# 改配置:改飞书表格 → 推一次空提交触发部署(部署时会自动拉表格)
#   git commit --allow-empty -m "chore: 刷新线上配置" && git push
# 不想走 CI、想立刻生效的话,在服务器上手动跑一遍部署脚本:
#   cd /opt/opentv && bash docker/deploy.sh
# 只想看表格会改什么(不落盘):
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/w" -w /w \
  node:22-bookworm-slim node scripts/feishu-env.mjs pull --dry

# 迁移状态(正常情况不用手动跑迁移)
docker compose exec app node ./node_modules/prisma/build/index.js migrate status
```

**磁盘**(现在构建在服务器上做,这一节比以前重要):40G 里镜像解包约 3.9G,
另外还有 Docker **构建缓存**(几个 GB,留着才能让下次构建跳过 `npm ci`)。
CI 每次部署后会自动清:悬空层 + 一周前的构建缓存 + 只留最近 5 个回滚标签。

```bash
docker system df                          # 看镜像/缓存各占多少
docker builder prune -f --keep-storage 8GB # 把构建缓存收到 8GB(部署脚本每次都会做)
docker builder prune -f                   # 清全部构建缓存(下次构建退化成冷构建)
docker system prune -af                   # 核选项:删掉所有未使用镜像(含回滚标签)
```

盘要满了先清构建缓存,那是最大头且最安全的。

**踩过的坑**:一开始按时间清(`until=168h` / `48h`),在一天推几次的节奏下等于没清 ——
实测一天就攒到 16.69GB,而全是当天的、一条都不满 48 小时,`prune` 报
`Total reclaimed space: 0B`。加上当时回滚标签留 5 个(每个 4.27GB),40G 的盘直接到 79%。
现在改成:回滚标签留 2 个 + 构建缓存按大小封顶 8GB + 超 85% 兜底清空。

---

## 出问题先看这几条

| 现象 | 原因 / 处理 |
| --- | --- |
| 浏览器打不开 | 安全组没放行 3000;或 `docker compose ps` 里 app 不是 healthy |
| 登录报 `Invalid origin` | `BETTER_AUTH_URL` 和你实际访问的地址不一致(端口/协议/域名都算) |
| 注册收不到验证码 | Resend 沙箱只能发到你自己的邮箱;验证域名后改 `EMAIL_FROM` |
| 画布里生成报「尚未配置 AI 服务密钥」 | 到「设置 → AI 服务」填 Evolink key |
| 容器退出码 137 | 被 OOM Killer 杀了。确认 swap 生效;`REMOTION_CONCURRENCY` 别调太大;构建期间别同时跑渲染 |
| CI 的「检查」步失败 | 代码本身的问题,看是 typecheck / lint / test 哪一项红了,本地跑同样的命令复现 |
| CI 的「部署」步失败 | `SSH_KEY` 贴少了 BEGIN/END 行、服务器没授权这把公钥,或 `/opt/opentv/.env` 没放 |
| 部署时构建失败且日志有 OOM | workflow 会自动停掉 app 腾内存重试一次;还失败就 SSH 上去 `docker compose build app` 看真实报错 |
| 磁盘满导致构建报 `input/output error` | 不是代码问题。`docker builder prune -f` 清构建缓存 |
| 域名打不开、但 IP:3000 能开 | 十有八九是**没备案**(境内服务器,换端口也没用);其次查安全组 80/443 和 DNS |
| Caddy 一直签不到证书 | 80 端口不通(安全组/备案),或 `SITE_DOMAIN` 和实际解析的域名对不上 |
| 换域名后登录 403 `Invalid origin` | 飞书表格里的 `BETTER_AUTH_URL` 没跟着改成 `https://你的域名` |
