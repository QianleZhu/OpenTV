#!/bin/sh
# 容器启动:先把数据库迁移到最新,再起服务。
# 用 migrate deploy(只应用已有迁移、绝不改 schema、不会问问题),这是生产唯一正确的姿势。
set -e

if [ -z "$DATABASE_URL" ]; then
  echo "✖ 缺少 DATABASE_URL,无法启动。请在 .env 或 compose 里配好数据库连接。" >&2
  exit 1
fi

echo "▸ 应用数据库迁移(prisma migrate deploy)"
node ./node_modules/prisma/build/index.js migrate deploy

echo "▸ 启动 OpenTV,监听 0.0.0.0:${PORT:-3000}"
exec ./node_modules/.bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}"
