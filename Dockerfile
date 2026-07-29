# OpenTV 生产镜像。三段式:装依赖 → 构建 → 只留运行时。
#
# 两个和普通 Next 应用不一样的地方,别动:
#   1) 用 `next start` 跑完整构建产物,不用 output:"standalone"。Remotion 渲染是
#      spawn 出去的独立子进程(remotion/render-cli.mjs),Next 的依赖追踪看不见它,
#      standalone 裁剪会把 @remotion/* 裁掉。
#   2) 运行层要装 Chrome Headless Shell 的系统库 —— Remotion 靠无头浏览器渲染每一帧。

# 基础镜像可换成加速镜像源,例如:
#   docker build --build-arg NODE_IMAGE=docker.1ms.run/library/node:22-bookworm-slim .
ARG NODE_IMAGE=node:22-bookworm-slim

########################  1. 依赖层(含 devDeps,构建要用)  ########################
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# 先只拷清单:改代码不会让 npm ci 的缓存层失效
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci


########################  2. 构建层  ########################
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# 构建期不连数据库,只要 URL 语法合法(Prisma Client 构造时会解析它)
ARG DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
ENV DATABASE_URL=$DATABASE_URL
RUN npx prisma generate && npm run build


########################  3. 运行层  ########################
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# openssl → Prisma 查询引擎;其余 → Remotion 的无头 Chrome;noto-cjk → 视频里的中文字幕
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssl ca-certificates fonts-liberation fonts-noto-cjk \
      libnss3 libnspr4 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 \
      libdrm2 libgbm1 libasound2 libpango-1.0-0 libcairo2 libxcomposite1 \
      libxdamage1 libxfixes3 libxrandr2 libxkbcommon0 libx11-6 libxcb1 \
      libxext6 libexpat1 \
    && rm -rf /var/lib/apt/lists/*

# 只装运行时依赖(不含 eslint/vitest/tsc 那一堆)
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npm cache clean --force

# prisma CLI 是 devDependency,但线上要用它跑 migrate deploy —— 从构建层搬过来,
# 版本天然与 lockfile 一致,不用再联网装一遍
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
COPY --from=builder /app/node_modules/@prisma/config ./node_modules/@prisma/config
RUN node ./node_modules/prisma/build/index.js generate

# 构建产物 + 运行时要读的源文件(remotion/ 是子进程 bundle 的输入,必须带上)
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY next.config.mjs remotion.config.ts tsconfig.json ./
COPY remotion ./remotion

# 预下载无头 Chrome,免得第一次渲染时才拉(拉不到不阻断构建:不渲视频也能用)
RUN ./node_modules/.bin/remotion browser ensure \
      || echo "!! 无头 Chrome 预装失败,首次渲染视频时会自行下载"

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && chown -R node:node /app

USER node
EXPOSE 3000

# 首页是静态的,不碰数据库 —— 适合当存活探针
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
