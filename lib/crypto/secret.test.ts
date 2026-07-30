import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { decryptSecret, encryptSecret, secretHint } from "./secret"

const original = process.env.BETTER_AUTH_SECRET

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = "test-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaa"
})

afterEach(() => {
  if (original === undefined) delete process.env.BETTER_AUTH_SECRET
  else process.env.BETTER_AUTH_SECRET = original
})

describe("encryptSecret / decryptSecret", () => {
  it("round-trips a value", () => {
    const key = "sk-abcdefghijklmnopqrstuvwxyz0123456789"
    expect(decryptSecret(encryptSecret(key))).toBe(key)
  })

  it("produces a different ciphertext every time (random nonce)", () => {
    const a = encryptSecret("same-value")
    const b = encryptSecret("same-value")
    expect(a).not.toBe(b)
    expect(decryptSecret(a)).toBe(decryptSecret(b))
  })

  it("keeps the v1 envelope shape", () => {
    const parts = encryptSecret("value").split(".")
    expect(parts).toHaveLength(4)
    expect(parts[0]).toBe("v1")
  })

  it("handles non-ASCII", () => {
    const value = "钥匙-🔑-key"
    expect(decryptSecret(encryptSecret(value))).toBe(value)
  })

  it("rejects a tampered ciphertext instead of returning garbage", () => {
    const token = encryptSecret("sk-original")
    const parts = token.split(".")
    // 把密文最后一个字符改掉
    const flipped = parts[3].slice(0, -1) + (parts[3].endsWith("A") ? "B" : "A")
    expect(() => decryptSecret([parts[0], parts[1], parts[2], flipped].join("."))).toThrow()
  })

  it("rejects a malformed token", () => {
    expect(() => decryptSecret("not-a-token")).toThrow(/格式不正确/)
    expect(() => decryptSecret("v2.a.b.c")).toThrow(/格式不正确/)
  })

  it("cannot be decrypted with a different secret", () => {
    const token = encryptSecret("sk-secret")
    process.env.BETTER_AUTH_SECRET = "another-secret-bbbbbbbbbbbbbbbbbbbb"
    expect(() => decryptSecret(token)).toThrow()
  })

  it("requires BETTER_AUTH_SECRET", () => {
    delete process.env.BETTER_AUTH_SECRET
    expect(() => encryptSecret("x")).toThrow(/BETTER_AUTH_SECRET/)
  })

  it("rejects empty input", () => {
    expect(() => encryptSecret("")).toThrow()
  })
})

describe("secretHint", () => {
  it("keeps only the last 4 characters", () => {
    expect(secretHint("sk-abcdefgh1234")).toBe("1234")
  })

  it("masks everything for very short values", () => {
    expect(secretHint("abc")).toBe("")
    expect(secretHint("")).toBe("")
  })
})
