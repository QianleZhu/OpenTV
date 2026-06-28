import Redis from "ioredis"
import { createRedisSecondaryStorage } from "./redis-storage"

const url = process.env.REDIS_URL || "redis://localhost:6379"

// Singleton — reuse across hot-reloads in dev
const globalForRedis = globalThis as unknown as { redis?: Redis }
export const redis = globalForRedis.redis ?? new Redis(url, { lazyConnect: false })
if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis

const prefix =
  process.env.REDIS_PREFIX ||
  `inspira:${process.env.NODE_ENV || "development"}`

export const redisSecondaryStorage = createRedisSecondaryStorage(redis, prefix)
