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
      modelId: "seedance-2.0-mini-ref",
      durationSec: 15,
      quality: "720p",
      requestId: `it-${userId}-1`,
    })
    expect(quote.credits).toBe(648) // 和单测里钉的是同一个数
    expect(await getBalance(userId)).toBe(5000 - 648)

    const { rows } = await listLedger({ userId })
    expect(rows.map((r) => r.kind)).toEqual(["spend", "grant"]) // 倒序
    expect(rows[0].balanceAfter).toBe(5000 - 648)
    // 计价明细快照留住了,半年后还能解释这 648 是怎么来的
    expect(rows[0].detail).toMatchObject({ kind: "video", durationSec: 15, quality: "720p" })
  })

  it("**并发扣费不会透支** —— 只够一笔时,十个并发只有一个成功", async () => {
    const { grantCredits, chargeForVideo, getBalance } = await import("./store")
    const { InsufficientCreditsError } = await import("./store")
    const userId = await makeUser("race")

    // 正好够一笔 15 秒 720p 的 Seedance 2.0
    await grantCredits({ userId, amount: 648 })

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        chargeForVideo({
          userId,
          modelId: "seedance-2.0-mini-ref",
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
    const opts = { userId, modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "480p", requestId }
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
        modelId: "seedance-2.0-mini-ref",
        durationSec: 15,
        quality: "720p",
        requestId: `it-${userId}-broke`,
      }),
    ).rejects.toMatchObject({ needed: 648, balance: 0 })

    await expect(
      chargeForVideo({
        userId,
        modelId: "seedance-2.0-mini-ref",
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

  it("文本按 token 后置结算,余额够时正常扣", async () => {
    const { grantCredits, settleTextUsage, getBalance, listLedger } = await import("./store")
    const userId = await makeUser("text")
    await grantCredits({ userId, amount: 10_000 })

    // 豆包输入与输出合计 $0.0709，积分按文本倍率向上取整。
    const r = await settleTextUsage({
      userId,
      modelId: "doubao-seed-2-1-lite",
      tokensIn: 500_000,
      tokensOut: 50_000,
    })
    expect(r).toMatchObject({ credits: 77, shortfall: 0 })
    expect(await getBalance(userId)).toBe(10_000 - 77)

    const { rows } = await listLedger({ userId })
    expect(rows[0].detail).toMatchObject({ kind: "text", tokensIn: 500_000, tokensOut: 50_000 })
  })

  it("**文本余额不够时扣到 0 为止,不抛错** —— 回复已经发出去了,报错没意义", async () => {
    const { grantCredits, settleTextUsage, getBalance, listLedger } = await import("./store")
    const userId = await makeUser("textshort")
    await grantCredits({ userId, amount: 10 }) // 余额不足

    const r = await settleTextUsage({
      userId,
      modelId: "doubao-seed-2-1-lite",
      tokensIn: 500_000,
      tokensOut: 50_000,
    })
    expect(r).toMatchObject({ credits: 10, shortfall: 67 })
    expect(await getBalance(userId)).toBe(0) // 扣干净,但不为负

    // 欠的那部分留了痕:将来要追回或做风控都有据可查
    const { rows } = await listLedger({ userId })
    expect(rows[0].detail).toMatchObject({ shortfall: 67 })
    expect(rows[0].note).toContain("67")
  })

  it("文本倍率为 0(回到「文本免费」)时不写流水", async () => {
    const prisma = await db()
    const { grantCredits, settleTextUsage, getBalance, listLedger } = await import("./store")
    const userId = await makeUser("textfree")
    await grantCredits({ userId, amount: 10_000 })

    await prisma.pricingOverride.upsert({
      where: { key: "markup.text" },
      create: { key: "markup.text", value: 0 },
      update: { value: 0 },
    })
    try {
      const r = await settleTextUsage({ userId, modelId: "doubao-seed-2-1-lite", tokensIn: 500_000, tokensOut: 50_000 })
      expect(r).toBeNull()
      expect(await getBalance(userId)).toBe(10_000)
      const { rows } = await listLedger({ userId })
      expect(rows.filter((x) => x.kind === "spend")).toHaveLength(0)
    } finally {
      await prisma.pricingOverride.deleteMany({ where: { key: "markup.text" } })
    }
  })

  it("余额为 0 时对话入门闸拦下(图片/视频靠精确扣费拦,文本只能靠这道)", async () => {
    const { assertCanSpendText, grantCredits, InsufficientCreditsError } = await import("./store")
    const userId = await makeUser("textgate")

    await expect(assertCanSpendText(userId)).rejects.toBeInstanceOf(InsufficientCreditsError)
    await grantCredits({ userId, amount: 1 })
    await expect(assertCanSpendText(userId)).resolves.toBeUndefined() // 有 1 分就放行
  })

  it("**按 taskId 退款要能活过进程重启** —— 孤儿任务对账就是在重启之后跑的", async () => {
    const { grantCredits, chargeForVideo, linkTaskToCharge, refundByTaskId, getBalance } =
      await import("./store")
    const userId = await makeUser("bytask")
    await grantCredits({ userId, amount: 100_000 })

    const requestId = `it-${userId}-task`
    const { quote, ledgerId } = await chargeForVideo({
      userId,
      modelId: "seedance-2.0-mini-ref",
      durationSec: 10,
      quality: "480p",
      requestId,
    })
    const taskId = `task-${userId}-abc`
    await linkTaskToCharge(ledgerId, taskId)

    // 这里**完全不碰进程内存里的那张 Map** —— 模拟的就是重启后的样子
    expect(await refundByTaskId(taskId)).toBe(true)
    expect(await getBalance(userId)).toBe(100_000)

    // 幂等:再退一次不会多退
    expect(await refundByTaskId(taskId)).toBe(false)
    expect(await getBalance(userId)).toBe(100_000)
    expect(quote.credits).toBeGreaterThan(0)
  })

  it("认不出的 taskId 退款 → false,不报错(自有密钥时代的老任务/不计费路径)", async () => {
    const { refundByTaskId } = await import("./store")
    expect(await refundByTaskId("task-does-not-exist")).toBe(false)
  })

  it("新用户赠送:只发一次,且只在还没钱包时发", async () => {
    const { ensureSignupGrant, getBalance, listLedger } = await import("./store")
    const { defaultResolvedPricing } = await import("@/lib/pricing/quote")
    const expected = defaultResolvedPricing().signupCredits
    const userId = await makeUser("signup")

    await ensureSignupGrant(userId)
    expect(await getBalance(userId)).toBe(expected)

    // 再调不重复发(幂等键 signup:<userId>,而且有钱包就直接跳过)
    await ensureSignupGrant(userId)
    await ensureSignupGrant(userId)
    expect(await getBalance(userId)).toBe(expected)
    const { rows } = await listLedger({ userId })
    expect(rows.filter((r) => r.kind === "grant")).toHaveLength(1)
  })

  it("赠送额度设成 0 = 不送(那就只能管理员手动发)", async () => {
    const prisma = await db()
    const { ensureSignupGrant, getBalance } = await import("./store")
    const userId = await makeUser("nosignup")
    await prisma.pricingOverride.upsert({
      where: { key: "signup.credits" },
      create: { key: "signup.credits", value: 0 },
      update: { value: 0 },
    })
    try {
      await ensureSignupGrant(userId)
      expect(await getBalance(userId)).toBe(0)
    } finally {
      await prisma.pricingOverride.deleteMany({ where: { key: "signup.credits" } })
    }
  })

  it("已经充过/发过的人不会再拿到赠送", async () => {
    const { ensureSignupGrant, grantCredits, getBalance } = await import("./store")
    const userId = await makeUser("paid")
    await grantCredits({ userId, amount: 500, note: "手动发放" })
    await ensureSignupGrant(userId)
    expect(await getBalance(userId)).toBe(500) // 没有额外多出赠送
  })

  it("用量聚合:按天 × 按模型汇总(原生 SQL,列名/时区最容易静默出错)", async () => {
    const { grantCredits, chargeForVideo, chargeForImage, settleTextUsage, refundCredits } =
      await import("./store")
    const { getUsageSummary } = await import("./usage")
    const userId = await makeUser("usage")
    await grantCredits({ userId, amount: 200_000, note: "测试发放" })

    await chargeForVideo({
      userId,
      modelId: "seedance-2.0-mini-ref",
      durationSec: 15,
      quality: "720p",
      requestId: `it-${userId}-u1`,
    })
    await chargeForImage({ userId, modelId: "seedream-5.0-flash", requestId: `it-${userId}-u2` })
    await settleTextUsage({ userId, modelId: "doubao-seed-2-1-lite", tokensIn: 500_000, tokensOut: 50_000 })
    // 一笔退回:**不能**被算进消耗,否则图上会出现负柱子
    await chargeForVideo({
      userId,
      modelId: "wan-3.0-ref",
      durationSec: 10,
      quality: "720p",
      requestId: `it-${userId}-u3`,
    })
    await refundCredits(`it-${userId}-u3`)

    const u = await getUsageSummary(userId, 30)

    // **被全额退回的 Wan 3.0 不在里面** —— 它实际花了 0,算进消耗就答错了
    expect(u.byModel.map((m) => m.modelId)).toEqual(["seedance-2.0-mini-ref", "doubao-seed-2-1-lite", "seedream-5.0-flash"])
    expect(u.byModel[0].credits).toBe(648)
    expect(u.byModel[1].credits).toBe(77)
    expect(u.byModel[2].credits).toBe(22)
    // 标签是中文名不是 id —— 账单上给用户看 id 没有意义
    expect(u.byModel[0].label).toBe("Seedance 2.0 Mini")

    // spent 是**净额**,和 byModel 之和一致(三处口径必须相同,否则用户以为哪里算错了)
    expect(u.spent).toBe(77 + 648 + 22)
    expect(u.spent).toBe(u.byModel.reduce((n, m) => n + m.credits, 0))
    expect(u.refunded).toBe(810) // Wan 3.0 10 秒 720p
    expect(u.granted).toBe(200_000)

    // 每天一行,没消费的日子也要在(否则 x 轴会把空档压掉)
    expect(u.daily).toHaveLength(30)
    const today = u.daily.at(-1)!
    expect(today["seedance-2.0-mini-ref"]).toBe(648)
    expect(today["seedream-5.0-flash"]).toBe(22)
    // 前几天没有消费,应该只有 date 一个键
    expect(Object.keys(u.daily[0])).toEqual(["date"])
  })

  it("用量聚合按人隔离 —— 别人的消耗不该出现在我的账单里", async () => {
    const { grantCredits, chargeForImage } = await import("./store")
    const { getUsageSummary } = await import("./usage")
    const mine = await makeUser("usage-mine")
    const theirs = await makeUser("usage-theirs")
    await grantCredits({ userId: theirs, amount: 10_000 })
    await chargeForImage({ userId: theirs, modelId: "seedream-5.0-flash", requestId: `it-${theirs}-x` })

    const u = await getUsageSummary(mine, 30)
    expect(u.byModel).toHaveLength(0)
    expect(u.spent).toBe(0)
  })

  it("线上改价立即生效(PricingOverride 覆盖代码默认值)", async () => {
    const prisma = await db()
    const { grantCredits, chargeForVideo, getBalance } = await import("./store")
    const userId = await makeUser("override")
    await grantCredits({ userId, amount: 100_000 })

    const key = "model.seedance-2.0-mini-ref.usdPerSecond.720p"
    await prisma.pricingOverride.upsert({
      where: { key },
      create: { key, value: 0.08 }, // 翻倍
      update: { value: 0.08 },
    })
    try {
      const { quote } = await chargeForVideo({
        userId,
        modelId: "seedance-2.0-mini-ref",
        durationSec: 15,
        quality: "720p",
        requestId: `it-${userId}-ov`,
      })
      expect(quote.credits).toBe(1296) // 648 的两倍(这次正好没有进位差)
      expect(await getBalance(userId)).toBe(100_000 - 1296)
    } finally {
      await prisma.pricingOverride.deleteMany({ where: { key } })
    }
  })
})
