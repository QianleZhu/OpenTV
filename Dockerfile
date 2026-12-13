# OpenTV 生产镜像。三段式:装依赖 → 构建 → 只留运行时。
#
# 两个和普通 Next 应用不一样的地方,别动:
#   1) 用 `next start` 跑完整构建产物,不用 output:"standalone"。Remotion 渲染是
#      spawn 出去的独立子进程(remotion/render-cli.mjs),Next 的依赖追踪看不见它,
#      standalone 裁剪会把 @remotion/* 裁掉。
#   2) 运行层要装 Chrome Headless Shell 的系统库 —— Remotion 靠无头浏览器渲染每一帧。

# 三个下载源【默认走国内加速】——官方源实测:apt 装 ffmpeg 4 分半、npm ci 撞超时能拖到
# 20 分钟、Docker Hub 常年拉不动。海外服务器上想用官方源,构建时覆盖回去:
#   docker build --build-arg NODE_IMAGE=node:22-bookworm-slim \
#                --build-arg NPM_REGISTRY=https://registry.npmjs.org \
#                --build-arg APT_MIRROR= .
ARG NODE_IMAGE=docker.1ms.run/library/node:22-bookworm-slim
ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG APT_MIRROR=mirrors.aliyun.com

########################  1. 依赖层(含 devDeps,构建要用)  ########################
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# ffmpeg 用系统包,不让 ffmpeg-static 去 GitHub Releases 下二进制(那一步常年超时):
# 它的 postinstall 看到 FFMPEG_BIN 指向的文件已存在就直接跳过下载。
ARG APT_MIRROR
RUN if [ -n "$APT_MIRROR" ]; then \
      sed -i "s|deb.debian.org|$APT_MIRROR|g" /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
ARG NPM_REGISTRY
ENV FFMPEG_BIN=/usr/bin/ffmpeg \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    NPM_CONFIG_FETCH_TIMEOUT=600000 \
    NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=180000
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
# 备案号必须走构建参数:落地页是构建期预渲染的静态页(X-Nextjs-Prerender),
# 页脚的 process.env.ICP_LICENSE 在 build 时求值,运行时 env_file 对它无效 ——
# 实测切域名后页脚不显示备案号就是这个原因。它本来就是要求公开展示的信息,进镜像无妨。
ARG ICP_LICENSE=""
ENV ICP_LICENSE=$ICP_LICENSE
RUN npx prisma generate && npm run build


########################  3. 运行层  ########################
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# openssl → Prisma 查询引擎;ffmpeg → 抽帧(同时让 ffmpeg-static 跳过下载);
# 其余 → Remotion 的无头 Chrome;noto-cjk → 视频里的中文字幕
ARG APT_MIRROR
RUN if [ -n "$APT_MIRROR" ]; then \
      sed -i "s|deb.debian.org|$APT_MIRROR|g" /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update && apt-get install -y --no-install-recommends \
      openssl ca-certificates ffmpeg fonts-liberation fonts-noto-cjk \
      libnss3 libnspr4 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 \
      libdrm2 libgbm1 libasound2 libpango-1.0-0 libcairo2 libxcomposite1 \
      libxdamage1 libxfixes3 libxrandr2 libxkbcommon0 libx11-6 libxcb1 \
      libxext6 libexpat1 \
    && rm -rf /var/lib/apt/lists/*

# 只装运行时依赖(不含 eslint/vitest/tsc 那一堆)。FFMPEG_BIN 同时是运行期配置:
# ffmpeg-static 的 index.js 认这个变量,抽帧会用系统 ffmpeg。
ARG NPM_REGISTRY
ENV FFMPEG_BIN=/usr/bin/ffmpeg \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    NPM_CONFIG_FETCH_TIMEOUT=600000 \
    NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=180000
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npm cache clean --force

# 预下载无头 Chrome(92MB),免得第一次渲染时才拉。拉不到不阻断构建:不渲视频也能用。
# ⚠️ 位置很关键:必须放在 COPY .next 之前。这一步只依赖 node_modules,放这儿就能跨部署
# 命中缓存;原先排在 COPY .next 之后,而 .next 每次构建都变,于是每次部署都重下一遍——
# 实测白烧 223 秒,占了一次增量部署 6 分 16 秒里的一大半。
RUN ./node_modules/.bin/remotion browser ensure \
      || echo "!! 无头 Chrome 预装失败,首次渲染视频时会自行下载"

# prisma CLI 是 devDependency,但线上要用它跑 migrate deploy —— 从构建层搬过来,
# 版本天然与 lockfile 一致,不用再联网装一遍
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
COPY --from=builder /app/node_modules/@prisma/config ./node_modules/@prisma/config
RUN node ./node_modules/prisma/build/index.js generate

# 构建产物 + 运行时要读的源文件(remotion/ 是子进程 bundle 的输入,必须带上)
# --chown 直接把归属写进这一层:.next 要可写(next/image 的优化缓存落在 .next/cache/images)。
# 千万别对整个 /app 做 chown -R:那会把 1.8G 的 node_modules 整棵复制成一个新层(实测 +1.98GB)。
# node_modules 保持 root 所有、其他人可读可执行,运行期不需要写它。
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder /app/public ./public
COPY next.config.mjs remotion.config.ts tsconfig.json ./
COPY remotion ./remotion
COPY lib/video-dsl ./lib/video-dsl
COPY lib/workflow/edit-schema.ts lib/workflow/initialize-edit.ts ./lib/workflow/
COPY lib/uid.ts ./lib/uid.ts

# 预打 Remotion 产物包(按内容哈希缓存):线上第一条渲染就不用现打包。
# 失败不阻断构建——运行时会自己打一次
RUN node remotion/prebundle.mjs || echo "!! Remotion 预打包失败,首次渲染时会现打"

COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

USER node
EXPOSE 3000

# 首页是静态的,不碰数据库 —— 适合当存活探针
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
