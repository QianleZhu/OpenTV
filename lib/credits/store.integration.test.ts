// 积分钱包的真库验证。**不花一分钱、不碰任何模型**,只打本地 Postgres,自建自清。
//   RUN_CREDITS_WALLET_IT=1 npm test -- credits/store.integration
//
// 为什么必须上真库:这里唯一真正危险的东西是「并发下会不会透支」,而那条保证来自
// Postgres 的行锁 + 带条件的 UPDATE。用 mock 测等于测我自己写的 mock,证明不了任何事
// (和邀请链接「并发抢次数」是同一类)。

import { readFileSync } from "node:fs"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"

// vitest 不自动加载 .env
try {
  const raw = readFileSync(path.resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const enabled = process.env.RUN_CREDITS_WALLET_IT === "1"

describe.skipIf(!enabled)("积分钱包(需 RUN_CREDITS_WALLET_IT=1)", () => {
  const created: string[] = []

  async function db() {
    const { prisma } = await import("@/lib/db")
    return prisma
  }

  /// 造一个只属于本次测试的用户,结束时连带删掉(级联清掉钱包与流水)
  async function makeUser(tag: string): Promise<string> {
    const prisma = await db()
    const id = `it-credits-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
    await prisma.user.create({
      data: { id, name: "积分测试", email: `${id}@example.invalid`, emailVerified: false },
    })
    created.push(id)
    return id
  }

  afterAll(async () => {
    const prisma = await db()
    if (created.length) await prisma.user.deleteMany({ where: { id: { in: created } } })
    await prisma.$disconnect().catch(() => {})
  })

  it("发放 → 扣费 → 余额与流水都对得上", async () => {
    const { grantCredits, chargeForVideo, getBalance, listLedger } = await import("./store")
    const userId = await makeUser("basic")

    await grantCredits({ userId, amount: 5000, note: "测试发放" })
    expect(await getBalance(userId)).toBe(5000)

    const { quote } = await chargeForVideo({
      userId,
      modelId: "seedance-ref",
      durationSec: 15,
      quality: "720p",
      requestId: `it-${userId}-1`,
    })
    expect(quote.credits).toBe(2625) // 和单测里钉的是同一个数
    expect(await getBalance(userId)).toBe(5000 - 2625)

    const { rows } = await listLedger({ userId })
    expect(rows.map((r) => r.kind)).toEqual(["spend", "grant"]) // 倒序
    expect(rows[0].balanceAfter).toBe(5000 - 2625)
    // 计价明细快照留住了,半年后还能解释这 2625 是怎么来的
    expect(rows[0].detail).toMatchObject({ kind: "video", durationSec: 15, quality: "720p" })
  })

  it("**并发扣费不会透支** —— 只够一笔时,十个并发只有一个成功", async () => {
    const { grantCredits, chargeForVideo, getBalance } = await import("./store")
    const { InsufficientCreditsError } = await import("./store")
    const userId = await makeUser("race")

    // 正好够一笔 15 秒 720p 的 Seedance 2.0
    await grantCredits({ userId, amount: 2625 })

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        chargeForVideo({
          userId,
          modelId: "seedance-ref",
          durationSec: 15,
          quality: "720p",
          requestId: `it-${userId}-race-${i}`, // 各自不同的幂等键,所以拦住它们的只能是余额
        }),
      ),
    )

    const ok = results.filter((r) => r.status === "fulfilled")
    const failed = results.filter((r) => r.status === "rejected")
    expect(ok).toHaveLength(1)
    expect(failed).toHaveLength(9)
    for (const f of failed) {
      expect((f as PromiseRejectedResult).reason).toBeInstanceOf(InsufficientCreditsError)
    }
    expect(await getBalance(userId)).toBe(0)
  })

  it("同一个 requestId 重复扣 → 只扣一次(重试不能双花)", async () => {
    const { grantCredits, chargeForVideo, getBalance } = await import("./store")
    const userId = await makeUser("idem")
    await grantCredits({ userId, amount: 5000 })

    const requestId = `it-${userId}-same`
    const opts = { userId, modelId: "seedance-ref", durationSec: 10, quality: "480p", requestId }
    const a = await chargeForVideo(opts)
    const b = await chargeForVideo(opts)

    expect(b.ledgerId).toBe(a.ledgerId)
    expect(await getBalance(userId)).toBe(5000 - a.quote.credits)
  })

  it("失败退回:退一次到位,重复退不会多退", async () => {
    const { grantCredits, chargeForVideo, refundCredits, getBalance } = await import("./store")
    const userId = await makeUser("refund")
    await grantCredits({ userId, amount: 5000 })

    const requestId = `it-${userId}-refund`
    const { quote } = await chargeForVideo({
      userId,
      modelId: "seedance-2.5-ref",
      durationSec: 20,
      quality: "480p",
      requestId,
    })
    expect(await getBalance(userId)).toBe(5000 - quote.credits)

    expect(await refundCredits(requestId)).toBe(true)
    expect(await getBalance(userId)).toBe(5000)
    expect(await refundCredits(requestId)).toBe(false) // 第二次是空操作
    expect(await getBalance(userId)).toBe(5000)
  })

  it("余额为 0 时直接被挡,错误里带「还差多少」", async () => {
    const { chargeForVideo, InsufficientCreditsError } = await import("./store")
    const userId = await makeUser("broke")

    await expect(
      chargeForVideo({
        userId,
        modelId: "seedance-ref",
        durationSec: 15,
        quality: "720p",
        requestId: `it-${userId}-broke`,
      }),
    ).rejects.toMatchObject({ needed: 2625, balance: 0 })

    await expect(
      chargeForVideo({
        userId,
        modelId: "seedance-ref",
        durationSec: 15,
        quality: "720p",
        requestId: `it-${userId}-broke2`,
      }),
    ).rejects.toBeInstanceOf(InsufficientCreditsError)
  })

  it("没登记价格的模型 → 报错,**不是悄悄免费**", async () => {
    const { grantCredits, chargeForVideo, UnpricedModelError, getBalance } = await import("./store")
    const userId = await makeUser("unpriced")
    await grantCredits({ userId, amount: 1000 })

    await expect(
      chargeForVideo({
        userId,
        modelId: "还没登记的模型",
        durationSec: 10,
        requestId: `it-${userId}-unpriced`,
      }),
    ).rejects.toBeInstanceOf(UnpricedModelError)
    expect(await getBalance(userId)).toBe(1000) // 一分没动
  })

  it("线上改价立即生效(PricingOverride 覆盖代码默认值)", async () => {
    const prisma = await db()
    const { grantCredits, chargeForVideo, getBalance } = await import("./store")
    const userId = await makeUser("override")
    await grantCredits({ userId, amount: 100_000 })

    const key = "model.seedance-ref.usdPerSecond.720p"
    await prisma.pricingOverride.upsert({
      where: { key },
      create: { key, value: 0.324 }, // 翻倍
      update: { value: 0.324 },
    })
    try {
      const { quote } = await chargeForVideo({
        userId,
        modelId: "seedance-ref",
        durationSec: 15,
        quality: "720p",
        requestId: `it-${userId}-ov`,
      })
      // 2624.4 分进位成 2625;翻倍后 5248.8 进位成 5249 —— **不是 2625×2**,
      // 每一单各自向上取整,差 1 是对的
      expect(quote.credits).toBe(5249)
      expect(await getBalance(userId)).toBe(100_000 - 5249)
    } finally {
      await prisma.pricingOverride.deleteMany({ where: { key } })
    }
  })
})
