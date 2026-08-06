import { describe, expect, it } from "vitest"
import {
  bindingSide,
  keyUsedPercent,
  spendableCredits,
  usedCredits,
  type Credits,
} from "./use-credits"

/// 实测数据(真跑 GET /v1/credits 拿到的):密钥额度远高于账户余额
const REAL: Credits = {
  token: { remaining: 810364.1601, used: 1714635.8399, unlimited: false },
  user: { remaining: 29559.227, used: 3711904.3376 },
}

describe("可用额度 = min(密钥剩余, 账户余额)", () => {
  it("账户余额更低时以它为准——只看密钥会以为还有八十万可用", () => {
    expect(spendableCredits(REAL)).toBeCloseTo(29559.227)
    expect(bindingSide(REAL)).toBe("account")
  })

  it("密钥额度更低时以密钥为准", () => {
    const c: Credits = { token: { remaining: 100, used: 900, unlimited: false }, user: { remaining: 5000, used: 0 } }
    expect(spendableCredits(c)).toBe(100)
    expect(bindingSide(c)).toBe("key")
  })

  it("密钥不限额时唯一约束是账户余额", () => {
    const c: Credits = { token: { remaining: 0, used: 900, unlimited: true }, user: { remaining: 5000, used: 0 } }
    expect(spendableCredits(c)).toBe(5000)
    expect(bindingSide(c)).toBe("account")
  })
})

describe("「已用」是 apikey 维度", () => {
  it("取 token.used,不是 user.used(后者是整个账号的历史累计)", () => {
    expect(usedCredits(REAL)).toBeCloseTo(1714635.8399)
    expect(usedCredits(REAL)).not.toBeCloseTo(REAL.user.used)
  })
})

describe("keyUsedPercent", () => {
  it("分母是这把密钥的总额度(已用 + 剩余)", () => {
    // 1714635.84 / (1714635.84 + 810364.16) = 67.9%
    expect(keyUsedPercent(REAL)).toBe(68)
  })

  it("不限额的密钥没有分母 → null,调用方不该画一根假的进度条", () => {
    expect(keyUsedPercent({ ...REAL, token: { ...REAL.token, unlimited: true } })).toBeNull()
  })

  it("总额度为 0(异常数据)也返回 null,不做除零", () => {
    expect(
      keyUsedPercent({ token: { remaining: 0, used: 0, unlimited: false }, user: { remaining: 1, used: 0 } }),
    ).toBeNull()
  })
})
