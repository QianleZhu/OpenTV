export type RedisStorageClient = {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<unknown>
  setex(key: string, ttl: number, value: string): Promise<unknown>
  del(key: string): Promise<unknown>
  eval(
    script: string,
    numberOfKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>
}

const INCREMENT_WITH_TTL = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`

const GET_AND_DELETE = `
local value = redis.call("GET", KEYS[1])
if value then
  redis.call("DEL", KEYS[1])
end
return value
`

export function createRedisSecondaryStorage(
  client: RedisStorageClient,
  prefix: string,
) {
  const storageKey = (key: string) => `${prefix}:${key}`

  return {
    async get(key: string) {
      return client.get(storageKey(key))
    },
    async set(key: string, value: string, ttl?: number) {
      if (ttl) {
        await client.setex(storageKey(key), ttl, value)
      } else {
        await client.set(storageKey(key), value)
      }
    },
    async delete(key: string) {
      await client.del(storageKey(key))
    },
    async increment(key: string, ttl: number) {
      const count = await client.eval(
        INCREMENT_WITH_TTL,
        1,
        storageKey(key),
        ttl,
      )
      return Number(count)
    },
    async getAndDelete(key: string) {
      return client.eval(GET_AND_DELETE, 1, storageKey(key))
    },
  }
}
