import Redis from "ioredis"
import { createRedisSecondaryStorage } from "./redis-storage"

const url = process.env.REDIS_URL || "redis://localhost:6379"

// Singleton — reuse across hot-reloads in dev。
// lazyConnect:第一条命令时才建连。这样 `next build` 这种「只 import 不发命令」的场景
// (Docker 构建、CI 里都没有 Redis)不会在模块加载时就去连一个不存在的服务;
// 运行时行为不变——命令会排队直到连上。
const globalForRedis = globalThis as unknown as { redis?: Redis }
export const redis = globalForRedis.redis ?? new Redis(url, { lazyConnect: true })
if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis

// 键前缀。改名会让旧前缀下的缓存成为孤儿:会话缓存失效(DB 里的 session 表还在,
// 下次读回落数据库,用户不会被登出)、限流计数清零——都无害。
const prefix =
  process.env.REDIS_PREFIX ||
  `opentv:${process.env.NODE_ENV || "development"}`

export const redisSecondaryStorage = createRedisSecondaryStorage(redis, prefix)
