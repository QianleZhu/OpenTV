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
import { quoteImage, quoteText, quoteVideo, type Quote } from "@/lib/pricing/quote"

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
  refImages?: number
  refVideoSeconds?: number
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
      refVideoSeconds: input.refVideoSeconds ?? 0,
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
  refImages?: number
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
      refImages: input.refImages ?? 0,
      costUsd: quote.costUsd,
      usdToCny: table.usdToCny,
      markup: table.markup.image,
    },
  })
  return { quote, ledgerId: entry.id }
}

/// 文本结算(**后置**:按真实 token 用量,调用结束才知道花了多少)。
///
/// 和图片/视频的 spend() 有一条关键差别:**余额不够时不抛错,而是扣到 0 为止**。
/// 理由是回复已经生成并发给用户了 —— 这时候报「余额不足」除了刷屏没有任何用,
/// 而把这一轮白送也不对(账上要有痕迹)。所以最多扣到 0,差额记在 detail.shortfall 里,
/// 将来要追回或做风控都有据可查。
/// 进不进对话的门由调用前那道 assertCanSpendText() 管,这里只负责如实记账。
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

  return prisma.$transaction(async (tx) => {
    await tx.creditAccount.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balance: 0 },
      update: {},
    })
    const before = await tx.creditAccount.findUniqueOrThrow({ where: { userId: input.userId } })
    const charged = Math.min(quote.credits, before.balance)
    const shortfall = quote.credits - charged

    if (charged > 0) {
      await tx.creditAccount.update({
        where: { userId: input.userId },
        data: { balance: { decrement: charged } },
      })
    }
    const after = await tx.creditAccount.findUniqueOrThrow({ where: { userId: input.userId } })
    await tx.creditLedger.create({
      data: {
        userId: input.userId,
        delta: -charged,
        balanceAfter: after.balance,
        kind: "spend",
        modelId: input.modelId,
        detail: {
          kind: "text",
          tokensIn: input.tokensIn,
          tokensOut: input.tokensOut,
          cacheReadTokens: input.cacheReadTokens ?? 0,
          cacheWriteTokens: input.cacheWriteTokens ?? 0,
          costUsd: quote.costUsd,
          usdToCny: table.usdToCny,
          markup: table.markup.text,
          // 应收但余额不够的部分。>0 说明这一轮欠了账
          ...(shortfall > 0 ? { shortfall } : {}),
        },
        projectId: input.projectId,
        // 文本没有幂等键:它是**后置**结算,一次调用只结算一次,不存在重试重复扣的场景
        // (真重试会是一次新的模型调用,也就该收第二次钱)
        ...(shortfall > 0 ? { note: `余额不足,少收 ${shortfall} 积分` } : {}),
      },
    })
    return { credits: charged, shortfall }
  })
}

/// 新用户的赠送积分,只发一次。
///
/// 为什么需要它:密钥改成全站一把之后,新注册的人余额是 0 —— 一次生成都跑不了,
/// 连产品长什么样都看不到。所以第一次真要花钱之前先发一笔。
/// 额度在 /admin/pricing 上调(键 signup.credits,0 = 不送,那就只能等管理员手动发)。
/// 幂等键 `signup:<userId>`,所以重复调用不会重复发。
export async function ensureSignupGrant(userId: string): Promise<void> {
  // 已经有钱包就说明发过或充过,直接跳过 —— 免得每次请求都查一遍配置
  if (await prisma.creditAccount.findUnique({ where: { userId }, select: { userId: true } })) return
  const amount = Math.floor((await resolvePricing()).signupCredits)
  if (!(amount > 0)) return
  await grantCredits({ userId, amount, note: "新用户赠送", requestId: `signup:${userId}` })
}

/// 对话的**入门闸**:余额为 0 就别让这一轮开始。
///
/// 为什么不冻结一个预估额:预估文本花费要猜输出长度,猜低了等于没挡、猜高了会把
/// 余额充足的用户拒掉。而单轮对话的绝对金额远小于一条视频,所以「有余额就放行、
/// 结束按实收」是划算的取舍 —— 代价是余额恰好见底时最后一轮会欠一点账(见 settleTextUsage)。
export async function assertCanSpendText(userId: string): Promise<void> {
  const table = await resolvePricing()
  if (table.markup.text <= 0) return // 文本不计费时没有门槛
  const balance = await getBalance(userId)
  if (balance <= 0) throw new InsufficientCreditsError(1, balance)
}

/// 把供应商的 taskId 记到那笔扣费上,**让退款凭据能活过进程重启**。
///
/// 为什么必须落库:扣费发生在「提交任务」时,而失败可能在几十分钟后才被发现,
/// 中间进程可能已经重启(热重载、部署、崩溃)。孤儿任务对账
/// (storyboard/resolve)存在的理由就是「那次请求死了」—— 那时候内存里的
/// 凭据一定没了,只靠内存就等于**失败的生成不退钱**。
export async function linkTaskToCharge(ledgerId: string, taskId: string): Promise<void> {
  const row = await prisma.creditLedger.findUnique({ where: { id: ledgerId } })
  if (!row) return
  const detail = (row.detail ?? {}) as Record<string, unknown>
  await prisma.creditLedger.update({
    where: { id: ledgerId },
    data: { detail: { ...detail, taskId } as Prisma.InputJsonValue },
  })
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
