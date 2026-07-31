import { afterEach, describe, expect, it } from "vitest"
import { uid } from "./uid"

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const realCrypto = globalThis.crypto

/** 换掉 globalThis.crypto —— crypto 是只读属性,只能用 defineProperty 顶掉。 */
function stubCrypto(value: unknown) {
  Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true })
}

afterEach(() => {
  stubCrypto(realCrypto)
})

describe("uid", () => {
  it("生成合法的 v4(版本位与变体位都对)", () => {
    for (let i = 0; i < 50; i++) expect(uid()).toMatch(V4)
  })

  it("不重复", () => {
    const seen = new Set(Array.from({ length: 5000 }, () => uid()))
    expect(seen.size).toBe(5000)
  })

  // 这就是线上那个 bug 的环境:http://<IP> 非安全上下文,浏览器不暴露 randomUUID,
  // 但 getRandomValues 照常可用。修复前这里会抛 "crypto.randomUUID is not a function"。
  describe("非安全上下文(无 randomUUID)", () => {
    it("退回 getRandomValues,不抛错且仍是合法 v4", () => {
      stubCrypto({ getRandomValues: realCrypto.getRandomValues.bind(realCrypto) })

      expect(() => uid()).not.toThrow()
      expect(uid()).toMatch(V4)
      expect(new Set(Array.from({ length: 1000 }, () => uid())).size).toBe(1000)
    })

    it("即使 crypto 整个不存在也能兜底(退到 Math.random)", () => {
      stubCrypto(undefined)

      expect(() => uid()).not.toThrow()
      expect(uid()).toMatch(V4)
    })

    it("每个字节都补零到两位(0x00 不能变成 '0')", () => {
      // 全零随机源 → 除去被强制写入的版本/变体位,其余必须是 '00'
      stubCrypto({ getRandomValues: (b: Uint8Array) => b.fill(0) })

      expect(uid()).toBe("00000000-0000-4000-8000-000000000000")
    })
  })
})
