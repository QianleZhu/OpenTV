import { describe, expect, it, vi } from "vitest"
import { createRedisSecondaryStorage } from "./redis-storage"

function fakeRedis() {
  return {
    del: vi.fn().mockResolvedValue(1),
    eval: vi.fn(),
    get: vi.fn().mockResolvedValue("value"),
    set: vi.fn().mockResolvedValue("OK"),
    setex: vi.fn().mockResolvedValue("OK"),
  }
}

describe("createRedisSecondaryStorage", () => {
  it("prefixes regular storage operations", async () => {
    const client = fakeRedis()
    const storage = createRedisSecondaryStorage(client, "test")

    await storage.get("session")
    await storage.set("plain", "one")
    await storage.set("expiring", "two", 60)
    await storage.delete("gone")

    expect(client.get).toHaveBeenCalledWith("test:session")
    expect(client.set).toHaveBeenCalledWith("test:plain", "one")
    expect(client.setex).toHaveBeenCalledWith("test:expiring", 60, "two")
    expect(client.del).toHaveBeenCalledWith("test:gone")
  })

  it("increments a fixed-window counter atomically", async () => {
    const client = fakeRedis()
    client.eval.mockResolvedValue(2)
    const storage = createRedisSecondaryStorage(client, "test")

    await expect(storage.increment("rate", 60)).resolves.toBe(2)
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      "test:rate",
      60,
    )
    expect(client.eval.mock.calls[0]?.[0]).toContain("EXPIRE")
  })

  it("gets and deletes a one-time value atomically", async () => {
    const client = fakeRedis()
    client.eval.mockResolvedValue("otp-value")
    const storage = createRedisSecondaryStorage(client, "test")

    await expect(storage.getAndDelete("verification")).resolves.toBe("otp-value")
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining("DEL"),
      1,
      "test:verification",
    )
    expect(client.eval.mock.calls[0]?.[0]).toContain("GET")
  })
})
