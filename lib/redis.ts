import Redis from "ioredis"

const url = process.env.REDIS_URL || "redis://localhost:6379"

// Singleton — reuse across hot-reloads in dev
const globalForRedis = globalThis as unknown as { redis?: Redis }
export const redis = globalForRedis.redis ?? new Redis(url, { lazyConnect: false })
if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis

const PREFIX = "inspira"

// better-auth `secondaryStorage` adapter (get/set/delete with optional TTL in seconds)
export const redisSecondaryStorage = {
  async get(key: string) {
    return redis.get(`${PREFIX}:${key}`)
  },
  async set(key: string, value: string, ttl?: number) {
    if (ttl) {
      await redis.setex(`${PREFIX}:${key}`, ttl, value)
    } else {
      await redis.set(`${PREFIX}:${key}`, value)
    }
  },
  async delete(key: string) {
    await redis.del(`${PREFIX}:${key}`)
  },
}
