# OpenTV 本地开发启动

Next.js 在 Windows 的 `D:\OpenTV` 运行，PostgreSQL 17 和 Redis 7.4 在 WSL Ubuntu 的 Docker 中运行。两个容器的数据保存在各自的 Docker 卷中，安装依赖使用 npm 和仓库的 `package-lock.json`。

## 启动已有的本地环境

打开一个 Ubuntu 终端，开发期间保持它打开，让 WSL 持续运行。Docker 随 Ubuntu 启动，如果没有运行，先执行 `sudo systemctl start docker`。

```bash
docker start opentv-dev-db opentv-dev-redis
docker exec opentv-dev-db pg_isready -h 127.0.0.1 -U postgres -d opentv
docker exec opentv-dev-redis redis-cli ping
```

数据库应显示 `accepting connections`，Redis 应返回 `PONG`。然后在 Windows PowerShell 启动项目。

```powershell
Set-Location D:\OpenTV
npm.cmd run dev -- --hostname 127.0.0.1 --port 3000
```

浏览器统一访问 [http://localhost:3000](http://localhost:3000)。停止 Next.js 时按 `Ctrl+C`。需要暂停数据库服务时，在 Ubuntu 执行 `docker stop opentv-dev-db opentv-dev-redis`。

## 在另一个环境首次搭建

在 Windows 安装 Node.js 24 和 npm，在 WSL Ubuntu 安装并启动 Docker Engine。在 Ubuntu 中执行以下命令创建容器。

```bash
docker run -d --name opentv-dev-db --restart unless-stopped \
  -p 127.0.0.1:5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=opentv \
  -v opentv-dev-pgdata:/var/lib/postgresql/data \
  pgvector/pgvector:0.8.6-pg17-bookworm

docker run -d --name opentv-dev-redis --restart unless-stopped \
  -p 127.0.0.1:6379:6379 \
  -v opentv-dev-redisdata:/data \
  redis:7.4-alpine redis-server --appendonly yes
```

在 Windows PowerShell 中，首次配置时把 [`.env.example`](../.env.example) 复制为 `.env`，按下面的值填写。数据库和 Redis 使用 IPv4 回环地址，浏览器和 OAuth 使用 `localhost`。

```dotenv
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/opentv?schema=public"
REDIS_URL="redis://127.0.0.1:6379"
REDIS_PREFIX="opentv:development"
BETTER_AUTH_URL="http://localhost:3000"
```

用以下命令生成 `BETTER_AUTH_SECRET` 并填入 `.env`。同一套本地数据库持续使用同一个密钥，否则已保存的 Evolink API Key 无法解密。`.env` 已被 Git 忽略。

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
npm.cmd ci
npx.cmd prisma generate
npx.cmd prisma migrate deploy
```

首次安装和锁文件更新后跑 `npm.cmd ci`。拉到新的 Prisma 迁移后再跑 `npx.cmd prisma migrate deploy`。如果 Windows 访问不到数据库，确认 Ubuntu 正在运行，并检查 Windows 自带的 PostgreSQL 是否占用了 `5432`。

## 填写第三方凭证

### GitHub 登录

在 [GitHub OAuth Apps](https://github.com/settings/developers) 创建一个 OAuth App。`Homepage URL` 写 `http://localhost:3000`，`Authorization callback URL` 写 `http://localhost:3000/api/auth/callback/github`。把 Client ID 和生成的 Client Secret 填进 `.env` 的 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`，然后重启 Next.js，在登录页点击 GitHub。另见 [GitHub OAuth App 文档](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) 和 [Better Auth GitHub 文档](https://better-auth.com/docs/authentication/github)。

凭证填好前也可以从[注册页](http://localhost:3000/register)创建本地账号。`INVITE_CODES` 留空时免填邀请码，`RESEND_API_KEY` 留空时从运行 Next.js 的终端日志读取验证码。

如果开发服务由本地配置流程在后台启动，可以在 PowerShell 中查看它的输出。

```powershell
Get-Content (Join-Path $env:TEMP 'opentv-local/next-dev.log') -Tail 40 -Wait
```

### Evolink

登录后打开[管理 → AI 服务](http://localhost:3000/admin/ai)，填写 Evolink API Key。高级选项可以留空，密钥保存到本地数据库。`ADMIN_EMAILS` 留空时，本地开发模式下登录账号可以打开管理页。真实的 AI 请求使用你的 Evolink 额度。

### 阿里云 OSS

在 `.env` 填入 `OSS_REGION`（例如 `oss-cn-hangzhou`）、`OSS_BUCKET`、`OSS_ACCESS_KEY_ID` 和 `OSS_ACCESS_KEY_SECRET`，然后重启 Next.js。使用标准阿里云 OSS 外网地址时，`OSS_ENDPOINT` 和 `OSS_CDN_URL` 留空即可。

头像、上传素材和转存的生成文件走 OSS。当前上传接口使用对象级 `public-read`，测试 Bucket 需要允许这类对象公开读取。要体验画布里的图片标注，还需要在 Bucket 的 CORS 规则中允许 `http://localhost:3000` 读取图片。
