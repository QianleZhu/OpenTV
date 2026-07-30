# 上线操作手册(腾讯云 4c4g / Ubuntu)

照着从上往下敲。每一步都给了「怎么确认这步成了」——不确认就往下走,出问题会很难定位。

目标形态:

```
你 merge dev → main
      ↓
GitHub Actions(墙外、x86)构建镜像 → 推腾讯云 TCR
      ↓ SSH
服务器 docker compose pull + up -d(容器启动自动跑数据库迁移)
```

服务器上**不放代码**,只放三个文件:`docker-compose.yml`、`.env`、(可选)`.feishu.env`。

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

腾讯云控制台 → 你的实例 → **安全组** → 添加入站规则:TCP **3000**,来源 `0.0.0.0/0`。

> 之后上了 HTTPS/域名(阶段 6),就把 3000 收回来、只放 80/443。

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
APP_IMAGE="ccr.ccs.tencentyun.com/opentv/app:bootstrap"   # ← 下一阶段用
```

`DATABASE_URL` / `REDIS_URL` **不用改** —— compose 会用容器网络里的 `db` / `redis` 覆盖它们。

**在服务器上**补两行:

```bash
cd /opt/opentv
nano .env       # 改 POSTGRES_PASSWORD,加 APP_IMAGE
```

---

## 阶段 4 · 先手动上线一次(证明能跑,再接 CI)

别一上来就指望 CI:先手动走通一遍,出问题范围小得多。

### 4.1 本机构建并推镜像

```bash
# 注意 --platform:你的 Mac 是 arm64,服务器是 x86,不指定会推错架构的镜像
docker build --platform linux/amd64 -t ccr.ccs.tencentyun.com/opentv/app:bootstrap .
docker push ccr.ccs.tencentyun.com/opentv/app:bootstrap
```

第一次构建约 5-15 分钟(取决于网速)。

### 4.2 服务器拉起来

```bash
cd /opt/opentv
docker login ccr.ccs.tencentyun.com -u <你的UIN>
docker compose pull
docker compose up -d
docker compose ps          # 三个服务都该是 Up,app 带 (healthy)
docker compose logs -f app # 该看到「应用数据库迁移」→「启动 OpenTV」→ Ready
```

**确认**:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/     # 200
```

浏览器打开 `http://111.231.166.169:3000` —— 落地页出来就成了。

### 4.3 注册第一个账号(有个坑)

注册要邮箱验证码,而 Resend 现在用的是**沙箱发件地址**,它**只能发到你自己 Resend 账号的邮箱**。
所以:**第一个账号就用你 Resend 账号的邮箱注册**,邀请码用 `.env` 里 `INVITE_CODES` 的值。

想让别人也能注册 → Resend 后台验证一个你自己的域名,然后把 `.env` 的
`EMAIL_FROM` 改成 `OpenTV <noreply@你的域名>`。

### 4.4 填 AI 密钥

登录后到「设置 → AI 服务」把 Evolink 的 key 填进去(线上不再从 .env 读密钥)。
填完点「测试连通」,弹「连通正常」才算好。

---

## 阶段 5 · 接上自动部署

### 5.1 给 CI 单独生成一把 SSH 密钥

别把你自己的私钥给 CI。**本机**执行:

```bash
ssh-keygen -t ed25519 -C "opentv-ci" -f ~/.ssh/opentv_ci -N ""
ssh-copy-id -i ~/.ssh/opentv_ci.pub ubuntu@111.231.166.169
ssh -i ~/.ssh/opentv_ci ubuntu@111.231.166.169 "echo CI 密钥可用"   # 确认
cat ~/.ssh/opentv_ci        # 全文(含 BEGIN/END 两行)贴进下面的 SSH_KEY
```

### 5.2 配 GitHub Secrets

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

### 5.3 试一次

```bash
git checkout main
git merge dev
git push
```

去仓库的 **Actions** 页看 `deploy` 这条流水线:`build` 绿了之后 `deploy` 会 SSH 上去
`pull` + `up -d`,并**等健康检查转绿**才算成功(90 秒不绿就打印容器日志并判失败)。

以后上线就只有这三行。数据库迁移在容器启动时自动跑,不用手动执行。

### 5.4 回滚

每次镜像都打两个标签:`latest` 和 `<commit 前 12 位>`。要回退:

```bash
# 服务器上
cd /opt/opentv
nano .env                         # APP_IMAGE 改成上一个 commit 的标签
docker compose up -d app
```

或在 Actions 页面手动触发 `deploy`(workflow_dispatch)跑旧 commit。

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
