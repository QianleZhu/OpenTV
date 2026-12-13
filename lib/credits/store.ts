// 积分钱包(server-only):余额、扣费、退回、发放、流水。
//
// ## 三条不能破的规矩
// 1. **扣费金额只在服务端算**(resolvePricing → quoteXxx),绝不接受客户端传来的积分数。
//    客户端那份报价只用于「按钮上标价」,是展示,不是凭据。
// 2. **不透支**:结算锁住钱包再扣减，余额最多扣到 0，差额记入流水。
// 3. **幂等**:requestId 唯一。同一次生成重试不能扣两次;退款也只退一次。
import "server-only"

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolvePricing } from "@/lib/pricing/store"
import { quoteImage, quoteText, quoteVideo, type Quote } from "@/lib/pricing/quote"

/// 模型缺少站内价格，调用方记录结算失败。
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

/// 结算一次模型调用。先锁钱包，再按可用余额扣减并记录差额。
async function spend(input: {
  userId: string
  amount: number
  modelId: string
  detail: Prisma.InputJsonObject
  requestId?: string
  projectId?: string
}) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("扣费金额必须是正整数积分")
  }

  await ensureSignupGrant(input.userId)
  return prisma.$transaction(async (tx) => {
    // 钱包懒创建。已存在就什么都不做(create 撞唯一键会抛,所以用 upsert 的空 update)
    await tx.creditAccount.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balance: 0 },
      update: {},
    })

    // 行锁同时串行化同一钱包的结算和发放，防止并发请求扣掉同一笔余额。
    const [account] = await tx.$queryRaw<{ balance: number }[]>`
      SELECT balance FROM credit_account WHERE "userId" = ${input.userId} FOR UPDATE
    `
    if (input.requestId) {
      const existing = await tx.creditLedger.findUnique({ where: { requestId: input.requestId } })
      if (existing) return existing
    }
    const charged = Math.min(input.amount, account.balance)
    const shortfall = input.amount - charged
    if (charged > 0) {
      await tx.creditAccount.update({
        where: { userId: input.userId },
        data: { balance: { decrement: charged } },
      })
    }

    return tx.creditLedger.create({
      data: {
        userId: input.userId,
        delta: -charged,
        balanceAfter: account.balance - charged,
        kind: "spend",
        modelId: input.modelId,
        detail: { ...input.detail, ...(shortfall > 0 ? { shortfall } : {}) },
        requestId: input.requestId,
        projectId: input.projectId,
        ...(shortfall > 0 ? { note: `站内积分少收 ${shortfall} 积分` } : {}),
      },
    })
  })
}

/// 按站内价目表结算供应商已接受的视频任务。
export async function chargeForVideo(input: {
  userId: string
  modelId: string
  durationSec: number
  quality?: string
  refImages?: number
  refVideoSeconds?: number
  requestId: string
  taskId?: string
  projectId?: string
}): Promise<{ quote: Quote; ledgerId: string | null }> {
  const table = await resolvePricing()
  const quote = quoteVideo(table, input)
  if (!quote) throw new UnpricedModelError(input.modelId)
  if (quote.credits === 0) return { quote, ledgerId: null }
  const entry = await spend({
    ...input,
    amount: quote.credits,
    detail: {
      kind: "video",
      durationSec: input.durationSec,
      quality: input.quality ?? null,
      refImages: input.refImages ?? 0,
      refVideoSeconds: input.refVideoSeconds ?? 0,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      // 当时的计价参数快照:半年后价目表早变了,不留这个就复原不出这笔怎么算的
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.video,
    },
  })
  return { quote, ledgerId: entry.id }
}

/// 按站内价目表结算供应商已接受的图片任务。
export async function chargeForImage(input: {
  userId: string
  modelId: string
  count?: number
  tier?: string
  refImages?: number
  requestId: string
  taskId?: string
  projectId?: string
}): Promise<{ quote: Quote; ledgerId: string | null }> {
  const table = await resolvePricing()
  const quote = quoteImage(table, input)
  if (!quote) throw new UnpricedModelError(input.modelId)
  if (quote.credits === 0) return { quote, ledgerId: null }
  const entry = await spend({
    ...input,
    amount: quote.credits,
    detail: {
      kind: "image",
      count: input.count ?? 1,
      tier: input.tier ?? null,
      refImages: input.refImages ?? 0,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.image,
    },
  })
  return { quote, ledgerId: entry.id }
}

/// 按供应商返回的实际 token 用量结算文本。
export async function settleTextUsage(input: {
  userId: string
  projectId?: string
  modelId: string
  /// 输入总数(含缓存部分)
  tokensIn: number
  tokensOut: number
  /// 其中缓存命中 / 写缓存的部分(命中价便宜一个数量级,必须分开算)
  cacheReadTokens?: number
  cacheWriteTokens?: number
}): Promise<{ credits: number; shortfall: number } | null> {
  const table = await resolvePricing()
  const quote = quoteText(table, input)
  if (!quote) throw new UnpricedModelError(input.modelId)
  // 倍率为 0(文本不计费)或用量太小不足 1 分 —— 都不必写流水
  if (quote.credits <= 0) return null

  const entry = await spend({
    ...input,
    amount: quote.credits,
    detail: {
      kind: "text",
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      cacheReadTokens: input.cacheReadTokens ?? 0,
      cacheWriteTokens: input.cacheWriteTokens ?? 0,
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.text,
    },
  })
  return { credits: Math.abs(entry.delta), shortfall: quote.credits + entry.delta }
}

/// 首次结算前按管理页配置发放一次赠送积分。
export async function ensureSignupGrant(userId: string): Promise<void> {
  // 已经有钱包就说明发过或充过,直接跳过 —— 免得每次请求都查一遍配置
  if (await prisma.creditAccount.findUnique({ where: { userId }, select: { userId: true } })) return
  const amount = Math.floor((await resolvePricing()).signupCredits)
  if (!(amount > 0)) return
  const requestId = `signup:${userId}`
  try {
    await grantCredits({ userId, amount, note: "新用户赠送", requestId })
  } catch (error) {
    // 首次并行生成时，另一笔结算可能已发放赠送积分。
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002" ||
        !(await prisma.creditLedger.findUnique({ where: { requestId } }))) throw error
  }
}

/// 按供应商 taskId 退款。找不到对应扣费就什么都不做(返回 false)——
/// 可能是自有密钥时代的老任务、也可能是不计费的路径,都不该报错
export async function refundByTaskId(taskId: string): Promise<boolean> {
  const row = await prisma.creditLedger.findFirst({
    where: { kind: "spend", detail: { path: ["taskId"], equals: taskId } },
    select: { requestId: true },
  })
  if (!row?.requestId) return false
  return refundCredits(row.requestId)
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
