# 上线操作手册(腾讯云 4c4g / Ubuntu)

照着从上往下敲。每一步都给了「怎么确认这步成了」——不确认就往下走,出问题会很难定位。

目标形态:

```
你 merge dev → main
      ↓
GitHub Actions(x86 runner,原生构建)构建镜像 → 推腾讯云 TCR
      ↓ SSH
服务器 docker compose pull + up -d(容器启动自动跑数据库迁移)
```

两条省事的原则,后面每一步都建立在它们之上:

- **服务器上不放代码**,只放三个文件:`docker-compose.yml`、`.env`、(可选)`.feishu.env`
- **本机不构建镜像**。Mac 是 arm64、服务器是 x86,跨架构构建要走 QEMU:实测 `npm ci`
  从 24 秒变 200 多秒,构建缓存能涨到 18GB(已经因此撞过一次 `input/output error`)。
  交给 GitHub 的 x86 runner——原生、免费、不占你的盘。

---

## 阶段 0 · 手上要有的东西

| 东西 | 值 |
| --- | --- |
| 服务器 | `111.231.166.169`,Ubuntu,4 核 4G,系统盘 40G |
| 登录方式 | 腾讯云控制台设的 root 密码或密钥;下面统一写 `ubuntu@`,你若是 root 就换成 `root@` |
| 本机 | 已装 Docker Desktop;代码在 main 分支 |

---

## 阶段 1 · 开通镜像仓库(腾讯云 TCR 个人版,免费)

为什么要它:服务器拉自家腾讯云仓库走**内网**,快且不计流量;Docker Hub 在国内拉不动。

1. 腾讯云控制台 → 搜索「容器镜像服务」→ 选**个人版** → 开通(免费)
2. 设置**访问凭证密码**(登录 registry 用的,不是你的账号密码)
3. 新建**命名空间**,例如 `opentv`
4. 新建**镜像仓库**,例如 `app` → 得到地址 `ccr.ccs.tencentyun.com/opentv/app`

用户名 = 你的腾讯云账号 **UIN**(一串数字,在账号信息里看);密码 = 第 2 步设的那个。

**确认这步成了**(本机执行):

```bash
docker login ccr.ccs.tencentyun.com -u <你的UIN>
# 提示 Login Succeeded 就对了
```

---

## 阶段 2 · 服务器打底(只做一次)

```bash
ssh ubuntu@111.231.166.169
```

### 2.1 装 Docker

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker $USER && newgrp docker
```

**确认**:

```bash
docker version | head -3        # 有 Client/Server 版本
docker compose version          # 有 v2.x
```

> `docker compose version` 说找不到命令的话,用官方脚本装:
> `curl -fsSL https://get.docker.com | sudo sh`

### 2.2 加 2G swap(保险)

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

### 2.3 建部署目录

```bash
sudo mkdir -p /opt/opentv && sudo chown $USER:$USER /opt/opentv
```

### 2.4 放行端口(容易漏!)

腾讯云控制台 → 你的实例 → 入站规则:**TCP 3000**,来源「全部 IPv4 地址」,策略「允许」。

> 入口名字按机型不同:**轻量应用服务器**叫「**防火墙**」,标准云服务器 **CVM** 叫「**安全组**」,
> 是同一件事。填法都是:应用类型`自定义` / 协议`TCP` / 端口`3000` / 策略`允许`。

三条别踩:

- **只放 3000,别放 5432 / 6379**。Postgres 和 Redis 在 compose 里没有对宿主机暴露端口
  (只在容器内网互通),数据库本来就不该露在公网。
- 上了域名 + HTTPS(阶段 6)之后**把 3000 这条删掉**,只留 80/443。
- 想更稳:测试期把「来源」改成你自己的公网 IP(`curl ifconfig.me` 查),验完再放开。
  不过注册有邀请码门禁,直接放开也可以接受。

---

## 阶段 3 · 把配置送上服务器

**在本机**(项目根目录)执行:

```bash
scp docker-compose.yml ubuntu@111.231.166.169:/opt/opentv/
scp .env               ubuntu@111.231.166.169:/opt/opentv/.env
```

`.env` 里这几项现在必须是线上的值:

```dotenv
BETTER_AUTH_URL="http://111.231.166.169:3000"   # 已改好
APT_MIRROR="mirrors.tencentyun.com"             # 已改好
REMOTION_CONCURRENCY="2"                        # 已改好
POSTGRES_PASSWORD="换成一串强密码"                # ← 上服务器后改
```

`DATABASE_URL` / `REDIS_URL` **不用改** —— compose 会用容器网络里的 `db` / `redis` 覆盖它们。

**在服务器上**改一处:

```bash
cd /opt/opentv
nano .env       # 把 POSTGRES_PASSWORD 改成强密码
```

`APP_IMAGE` 不用你填 —— 每次部署 CI 会把它改写成这次 commit 的镜像标签。

---

## 阶段 4 · 配 GitHub Secrets

**不要在 Mac 上构建镜像。** 你的服务器是 x86、Mac 是 arm64,跨架构构建要走 QEMU 模拟:
实测 `npm ci` 从 24 秒变成 200 多秒(慢 8 倍),还会多出一整套 amd64 的层把磁盘吃穿
(我们已经因此撞过一次 `input/output error`)。GitHub 的 runner 本身就是 x86,
原生构建、免费、不占你的盘——**首个镜像也交给它**。

### 4.1 给 CI 单独生成一把 SSH 密钥

别把你自己的私钥给 CI。**本机**执行:

```bash
ssh-keygen -t ed25519 -C "opentv-ci" -f ~/.ssh/opentv_ci -N ""
ssh-copy-id -i ~/.ssh/opentv_ci.pub ubuntu@111.231.166.169
ssh -i ~/.ssh/opentv_ci ubuntu@111.231.166.169 "echo CI 密钥可用"   # 确认
cat ~/.ssh/opentv_ci        # 全文(含 BEGIN/END 两行)贴进下面的 SSH_KEY
```

### 4.2 填 Secrets

仓库 → Settings → Secrets and variables → Actions → New repository secret:

| 名字 | 值 |
| --- | --- |
| `REGISTRY` | `ccr.ccs.tencentyun.com` |
| `REGISTRY_USERNAME` | 你的腾讯云 UIN |
| `REGISTRY_PASSWORD` | 阶段 1 设的访问凭证密码 |
| `IMAGE_NAME` | `ccr.ccs.tencentyun.com/opentv/app` |
| `SSH_HOST` | `111.231.166.169` |
| `SSH_USER` | `ubuntu`(或 `root`) |
| `SSH_KEY` | `~/.ssh/opentv_ci` 的**全文** |
| `DEPLOY_DIR` | `/opt/opentv` |
| `SSH_PORT` | 可选,默认 22 |

### 4.3 服务器上先 docker login 一次

CI 每次会自己登录,但你手动排查时也会用到:

```bash
ssh ubuntu@111.231.166.169
docker login ccr.ccs.tencentyun.com -u <你的UIN>
```

---

## 阶段 5 · 第一次上线(让 CI 干)

```bash
git checkout main
git merge dev
git push
```

去仓库 **Actions** 页看 `deploy`:

1. `build` —— 在 x86 runner 上构建并推两个标签(`latest` + `<commit 前 12 位>`),约 5-10 分钟
2. `deploy` —— SSH 到服务器:改写 `.env` 的 `APP_IMAGE` → `docker compose pull app`
   → `up -d` → **轮询健康检查,转绿才算成功**(90 秒不绿就打印容器日志并判失败)

数据库迁移在容器启动时自动跑(entrypoint 里先 `prisma migrate deploy` 再起服务),不用手动执行。

**确认**:

```bash
ssh ubuntu@111.231.166.169 'cd /opt/opentv && docker compose ps'
# 三个服务都 Up,app 带 (healthy)
curl -s -o /dev/null -w "%{http_code}\n" http://111.231.166.169:3000/    # 200
```

浏览器打开 `http://111.231.166.169:3000` —— 落地页出来就成了。

> **CI 挂了怎么办**:`build` 步失败多半是镜像仓库登录(用户名要 UIN、密码是访问凭证);
> `deploy` 步失败多半是 `SSH_KEY` 少贴了 BEGIN/END 行,或服务器 `/opt/opentv` 里
> 还没有 `docker-compose.yml` / `.env`(见阶段 3)。

### 5.1 注册第一个账号(有个坑)

注册要邮箱验证码,而 Resend 现在用的是**沙箱发件地址**,它**只能发到你自己 Resend 账号的邮箱**。
所以:**第一个账号就用你 Resend 账号的邮箱注册**,邀请码用 `.env` 里 `INVITE_CODES` 的值。

想让别人也能注册 → Resend 后台验证一个你自己的域名,然后把 `.env` 的
`EMAIL_FROM` 改成 `OpenTV <noreply@你的域名>`。

### 5.2 填 AI 密钥

登录后到「设置 → AI 服务」把 Evolink 的 key 填进去(线上不再从 .env 读密钥)。
填完点「测试连通」,弹「连通正常」才算好。

### 5.3 以后的每次上线与回滚

上线就三行:`git checkout main && git merge dev && git push`。

回滚(每次镜像都带 commit 标签,就是为了这个):

```bash
ssh ubuntu@111.231.166.169
cd /opt/opentv
nano .env                    # APP_IMAGE 改成上一个 commit 的标签
docker compose up -d app
```

或在 Actions 页手动触发 `deploy`(workflow_dispatch)跑旧 commit。

<details>
<summary>万一你必须本地构建(不推荐,展开看代价)</summary>

```bash
docker build --platform linux/amd64 -t ccr.ccs.tencentyun.com/opentv/app:manual .
docker push ccr.ccs.tencentyun.com/opentv/app:manual
```

代价(实测):QEMU 模拟下 `npm ci` 约 200 秒/次(共两次),整体 20-30 分钟;
构建缓存能涨到 18GB 左右。开始前先确认 Mac 至少有 **25GB 空闲**,否则会在
`COPY --from=deps` 这类大拷贝步骤上报 `input/output error`(那不是代码问题,是磁盘满)。
撞上了就:`docker builder prune -af && docker image prune -af`,必要时重启 Docker Desktop
让 `Docker.raw` 收缩。

</details>

---

## 阶段 6 · 上域名 + HTTPS(建议做)

### 要不要装 nginx?

| 情况 | 要不要反代 |
| --- | --- |
| 现在这样直连 `http://IP:3000` | **不用**。Next 自己听 3000,装 nginx 只是多一层 |
| 要上域名 + HTTPS | **要一层**,但推荐 **Caddy** 而不是 nginx——证书自动申请和续期,配置三行 |
| 80 端口还要给别的服务用 / 你已经很熟 nginx | 用 nginx 也行,但有四处必须改,见下面「用 nginx 的话」 |

反代**不解决**性能问题:Next 自己就能扛住这点流量,瓶颈在渲染的内存,不在 HTTP 层。
它解决的是三件事:HTTPS、隐藏 3000 端口、以后想加别的服务时能共用 80/443。

### 方案 A(推荐):Caddy

自动申请并续期证书:

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile > /dev/null <<'EOF'
你的域名.com {
    reverse_proxy 127.0.0.1:3000
}
EOF
sudo systemctl restart caddy
```

然后:

1. 域名解析 A 记录指向 `111.231.166.169`
2. 安全组放行 **80 / 443**,把 **3000 收掉**(只让 Caddy 对外)
3. `.env` 的 `BETTER_AUTH_URL` 改成 `https://你的域名.com`
4. `docker compose up -d app` 重启生效

> ⚠️ 第 3 步必须做。`BETTER_AUTH_URL` 是登录的可信来源白名单,不改的话从新域名登录会被判
> `Invalid origin` 直接 403(这个坑我在本地验证时踩过一次)。

### 方案 B:用 nginx 的话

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

## 阶段 7 · 日常运维

```bash
cd /opt/opentv

docker compose ps                    # 看状态
docker compose logs -f app           # 看日志
docker compose logs --tail=100 app   # 看最近 100 行

# 备份数据库(建议加个 crontab 每天跑)
docker compose exec db pg_dump -U postgres opentv > backup-$(date +%F).sql

# 改配置:改飞书表格 → 服务器上重新拉 → 重启
npm run env:pull -- --write && docker compose up -d app
#（服务器没装 node 就直接 nano .env)

# 迁移状态(正常情况不用手动跑迁移)
docker compose exec app node ./node_modules/prisma/build/index.js migrate status
```

**磁盘**:40G 里镜像解包约 3.9G。旧镜像会累积,CI 每次部署后会 `docker image prune -f`;
手动清:`docker system prune -af`(注意会删掉所有未使用镜像)。

---

## 出问题先看这几条

| 现象 | 原因 / 处理 |
| --- | --- |
| 浏览器打不开 | 安全组没放行 3000;或 `docker compose ps` 里 app 不是 healthy |
| 登录报 `Invalid origin` | `BETTER_AUTH_URL` 和你实际访问的地址不一致(端口/协议/域名都算) |
| 注册收不到验证码 | Resend 沙箱只能发到你自己的邮箱;验证域名后改 `EMAIL_FROM` |
| 画布里生成报「尚未配置 AI 服务密钥」 | 到「设置 → AI 服务」填 Evolink key |
| 容器退出码 137 | 被 OOM Killer 杀了。别在服务器上 `--build`;确认 swap 生效;`REMOTION_CONCURRENCY` 别调太大 |
| CI 的 build 步失败 | 多半是镜像仓库登录(用户名要 UIN、密码是访问凭证) |
| CI 的 deploy 步失败 | 多半是 `SSH_KEY` 贴少了 BEGIN/END 行,或服务器没授权这把公钥 |
