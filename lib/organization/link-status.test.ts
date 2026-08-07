import { describe, expect, it } from "vitest"
import { linkStatus, type LinkGates } from "./link-status"

const NOW = new Date("2026-08-07T12:00:00Z")

// 一条刚建好、什么闸都没踩的链接
const fresh: LinkGates = { revokedAt: null, expiresAt: null, maxUses: null, usedCount: 0 }

describe("linkStatus", () => {
  it("三道闸都没踩到时可用", () => {
    expect(linkStatus(fresh, NOW)).toEqual({ active: true })
  })

  it("撤销后立刻失效", () => {
    const r = linkStatus({ ...fresh, revokedAt: new Date("2026-08-01") }, NOW)
    expect(r.active).toBe(false)
    if (!r.active) expect(r.reason).toContain("撤销")
  })

  it("撤销优先于其它原因 —— 手动撤销的链接不该被说成「过期」", () => {
    const r = linkStatus(
      { revokedAt: new Date("2026-08-01"), expiresAt: new Date("2026-08-02"), maxUses: 1, usedCount: 5 },
      NOW,
    )
    expect(r.active).toBe(false)
    if (!r.active) expect(r.reason).toContain("撤销")
  })

  it("到期时刻本身算过期(边界取 <=,不留一瞬间的可用窗口)", () => {
    expect(linkStatus({ ...fresh, expiresAt: NOW }, NOW).active).toBe(false)
    expect(linkStatus({ ...fresh, expiresAt: new Date(NOW.getTime() + 1) }, NOW).active).toBe(true)
  })

  it("没有 expiresAt 就不看时间", () => {
    expect(linkStatus({ ...fresh, expiresAt: null }, NOW).active).toBe(true)
  })

  it("用满次数后失效;没到上限仍可用", () => {
    expect(linkStatus({ ...fresh, maxUses: 3, usedCount: 2 }, NOW).active).toBe(true)
    expect(linkStatus({ ...fresh, maxUses: 3, usedCount: 3 }, NOW).active).toBe(false)
    // 并发下 usedCount 有可能被推过头,超出也必须判失效而不是绕回可用
    expect(linkStatus({ ...fresh, maxUses: 3, usedCount: 9 }, NOW).active).toBe(false)
  })

  it("maxUses 为 null = 不限次数,用了多少次都还能用", () => {
    expect(linkStatus({ ...fresh, maxUses: null, usedCount: 999 }, NOW).active).toBe(true)
  })

  it("maxUses 为 0 直接不可用(建链接时不该产生这种值,但判定得守住)", () => {
    expect(linkStatus({ ...fresh, maxUses: 0, usedCount: 0 }, NOW).active).toBe(false)
  })
})
