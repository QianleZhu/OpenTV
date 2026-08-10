// 积分钱包(server-only):余额、扣费、退回、发放、流水。
//
// ## 三条不能破的规矩
// 1. **扣费金额只在服务端算**(resolvePricing → quoteXxx),绝不接受客户端传来的积分数。
//    客户端那份报价只用于「按钮上标价」,是展示,不是凭据。
// 2. **不透支**:靠带条件的原子 UPDATE(balance >= amount),不是「先查再扣」——
//    后者在并发下两笔都能读到同一个余额,双双通过。库上还有 CHECK 兜底。
// 3. **幂等**:requestId 唯一。同一次生成重试不能扣两次;退款也只退一次。
import "server-only"

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolvePricing } from "@/lib/pricing/store"
import { quoteImage, quoteVideo, type Quote } from "@/lib/pricing/quote"

/// 余额不够。带上还差多少,前端才能说「还差 300 积分」而不是干巴巴一句「余额不足」
export class InsufficientCreditsError extends Error {
  constructor(
    readonly needed: number,
    readonly balance: number,
  ) {
    super(`积分不足:本次需要 ${needed},当前余额 ${balance}`)
    this.name = "InsufficientCreditsError"
  }
}

/// 模型没登记价格。**宁可挡住也不要悄悄免费** —— 白送几个月都不一定有人发现
export class UnpricedModelError extends Error {
  constructor(readonly modelId: string) {
    super(`模型 ${modelId} 没有登记价格,无法计费`)
    this.name = "UnpricedModelError"
  }
}

export type LedgerKind = "grant" | "spend" | "refund" | "adjust"

/// 当前余额。没钱包就是 0(钱包懒创建,注册时不预建空行)
export async function getBalance(userId: string): Promise<number> {
  const account = await prisma.creditAccount.findUnique({ where: { userId } })
  return account?.balance ?? 0
}

/// 扣费。amount 必须 > 0。
/// requestId 用于幂等:重复调用返回**首次**那条流水,不会再扣一次
async function spend(input: {
  userId: string
  amount: number
  modelId: string
  detail: Prisma.InputJsonValue
  requestId: string
  projectId?: string
}) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("扣费金额必须是正整数积分")
  }

  const existing = await prisma.creditLedger.findUnique({ where: { requestId: input.requestId } })
  if (existing) return existing

  return prisma.$transaction(async (tx) => {
    // 钱包懒创建。已存在就什么都不做(create 撞唯一键会抛,所以用 upsert 的空 update)
    await tx.creditAccount.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balance: 0 },
      update: {},
    })

    // 关键的一步:条件 + 扣减在同一条 UPDATE 里。
    // 影响行数为 0 只有一种解释——余额不够。并发下两笔扣费会被行锁串行化,不可能都通过
    const updated = await tx.creditAccount.updateMany({
      where: { userId: input.userId, balance: { gte: input.amount } },
      data: { balance: { decrement: input.amount } },
    })
    if (updated.count === 0) {
      const balance = (await tx.creditAccount.findUnique({ where: { userId: input.userId } }))?.balance ?? 0
      throw new InsufficientCreditsError(input.amount, balance)
    }

    const account = await tx.creditAccount.findUniqueOrThrow({ where: { userId: input.userId } })
    return tx.creditLedger.create({
      data: {
        userId: input.userId,
        delta: -input.amount,
        balanceAfter: account.balance,
        kind: "spend",
        modelId: input.modelId,
        detail: input.detail,
        requestId: input.requestId,
        projectId: input.projectId,
      },
    })
  })
}

/// 视频扣费。价格由服务端按「当前生效价目表」算,时长/画质在调用前就是确定的,
/// 所以这个数就是最终金额,不需要事后对账
export async function chargeForVideo(input: {
  userId: string
  modelId: string
  durationSec: number
  quality?: string
  /// 参考图张数。MiniMax H3 第 6 张起每张加钱,别的模型不看这个
  refImages?: number
  requestId: string
  projectId?: string
}): Promise<{ quote: Quote; ledgerId: string }> {
  const table = await resolvePricing()
  const quote = quoteVideo(table, input)
  if (!quote) throw new UnpricedModelError(input.modelId)
  const entry = await spend({
    ...input,
    amount: quote.credits,
    detail: {
      kind: "video",
      durationSec: input.durationSec,
      quality: input.quality ?? null,
      refImages: input.refImages ?? 0,
      // 当时的计价参数快照:半年后价目表早变了,不留这个就复原不出这笔怎么算的
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.video,
    },
  })
  return { quote, ledgerId: entry.id }
}

/// 图片扣费
export async function chargeForImage(input: {
  userId: string
  modelId: string
  count?: number
  tier?: string
  requestId: string
  projectId?: string
}): Promise<{ quote: Quote; ledgerId: string }> {
  const table = await resolvePricing()
  const quote = quoteImage(table, input)
  if (!quote) throw new UnpricedModelError(input.modelId)
  const entry = await spend({
    ...input,
    amount: quote.credits,
    detail: {
      kind: "image",
      count: input.count ?? 1,
      tier: input.tier ?? null,
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.image,
    },
  })
  return { quote, ledgerId: entry.id }
}

/// 退回。生成失败/超时时调用,把这笔原样退回去。
/// 幂等键是「原键:refund」——重试退款不会退两次;原单不存在就什么都不做
export async function refundCredits(requestId: string): Promise<boolean> {
  const original = await prisma.creditLedger.findUnique({ where: { requestId } })
  if (!original || original.kind !== "spend") return false
  const refundKey = `${requestId}:refund`
  if (await prisma.creditLedger.findUnique({ where: { requestId: refundKey } })) return false

  const amount = -original.delta // delta 是负的
  await prisma.$transaction(async (tx) => {
    await tx.creditAccount.update({
      where: { userId: original.userId },
      data: { balance: { increment: amount } },
    })
    const account = await tx.creditAccount.findUniqueOrThrow({ where: { userId: original.userId } })
    await tx.creditLedger.create({
      data: {
        userId: original.userId,
        delta: amount,
        balanceAfter: account.balance,
        kind: "refund",
        modelId: original.modelId,
        detail: original.detail ?? Prisma.JsonNull,
        requestId: refundKey,
        projectId: original.projectId,
        note: "生成失败,已退回",
      },
    })
  })
  return true
}

/// 发放积分(后台手动/赠送)。支付通道接进来之前,这是积分进账的唯一入口
export async function grantCredits(input: {
  userId: string
  amount: number
  note?: string
  /// 幂等键(如订单号)。不传就每次都发——手动发放时是想要的
  requestId?: string
}): Promise<number> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("发放金额必须是正整数积分")
  }
  if (input.requestId) {
    const existing = await prisma.creditLedger.findUnique({ where: { requestId: input.requestId } })
    if (existing) return existing.balanceAfter
  }

  return prisma.$transaction(async (tx) => {
    await tx.creditAccount.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balance: input.amount },
      update: { balance: { increment: input.amount } },
    })
    const account = await tx.creditAccount.findUniqueOrThrow({ where: { userId: input.userId } })
    await tx.creditLedger.create({
      data: {
        userId: input.userId,
        delta: input.amount,
        balanceAfter: account.balance,
        kind: "grant",
        requestId: input.requestId,
        note: input.note,
      },
    })
    return account.balance
  })
}

/// 流水(账单页用)。按时间倒序,游标分页
export async function listLedger(input: { userId: string; limit?: number; cursor?: string }) {
  const take = Math.min(input.limit ?? 50, 200)
  const rows = await prisma.creditLedger.findMany({
    where: { userId: input.userId },
    orderBy: { createdAt: "desc" },
    take: take + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  })
  const hasMore = rows.length > take
  return { rows: rows.slice(0, take), nextCursor: hasMore ? rows[take - 1].id : null }
}
