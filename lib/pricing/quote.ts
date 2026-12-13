// 报价:上游美元成本 → 人民币 → 积分。**纯函数,不碰数据库**。
//
// 为什么要能在客户端跑:视频节点上改时长/画质/模型时,价格必须**当场**变
// 例如同一条 Seedance 2.5 视频改成 4K，按 4K 每秒费率报价。
// 每改一下打一次接口既慢又抖,所以客户端拿一份「已解析的价目表」(含线上覆盖),自己算。
// 解析在服务端做一次(lib/pricing/store.ts),客户端只消费结果 —— 覆盖值仍是服务端说了算。
//
// ⚠️ 服务端扣费时**必须自己再算一遍**,绝不能信客户端传来的积分数。
// 这两边算的是同一个函数,所以不会不一致;但信任边界在服务端。

import {
  CREDIT_CNY,
  PRICING_CONFIG,
  PRICING_REGISTRY,
  type ModelPricing,
} from "./registry"

/// 已解析的价目表:代码默认值叠加线上覆盖之后的样子。客户端拿到的就是它
export type ResolvedPricing = {
  /// 新用户赠送积分(不是价格,但同属「线上可调的钱相关配置」,放一起省一张表)
  signupCredits: number
  usdToCny: number
  markup: { video: number; image: number; text: number }
  models: Record<string, ModelPricing>
}

export type Quote = {
  /// 要扣的积分(整数,已向上取整)
  credits: number
  /// 我们付给上游的成本(美元),用于内部核算与毛利检查,**不展示给用户**
  costUsd: number
  /// 售价(人民币),展示用
  priceCny: number
}

/// 代码默认值组成的价目表(没有任何线上覆盖时就是它)
export function defaultResolvedPricing(): ResolvedPricing {
  const models: Record<string, ModelPricing> = {}
  for (const entry of PRICING_REGISTRY) models[entry.modelId] = entry.pricing
  return {
    signupCredits: PRICING_CONFIG.signupCredits,
    usdToCny: PRICING_CONFIG.usdToCny,
    markup: { ...PRICING_CONFIG.markup },
    models,
  }
}

/// 深拷贝一个定价对象(改档位价时不能改到原表上)
function clonePricing(p: ModelPricing): ModelPricing {
  if (p.kind === "video") return {
    ...p,
    usdPerSecond: { ...p.usdPerSecond },
    ...(p.videoRef ? { videoRef: { ...p.videoRef, usdPerSecond: { ...p.videoRef.usdPerSecond } } } : {}),
  }
  if (p.kind === "image") return { ...p, usdPerImage: { ...p.usdPerImage } }
  return { ...p }
}

/// 把「键 → 数值」的覆盖叠到默认值上。键的形状见 registry.ts 的 CONFIG_KEYS / modelPriceKey。
/// 认不出的键**直接忽略**:管理页删过的字段、手改坏的行,不该让整张表崩掉
export function applyOverrides(
  base: ResolvedPricing,
  overrides: Record<string, number>,
): ResolvedPricing {
  const out: ResolvedPricing = {
    signupCredits: base.signupCredits,
    usdToCny: base.usdToCny,
    markup: { ...base.markup },
    models: { ...base.models },
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Number.isFinite(value) || value < 0) continue // 负价 / NaN 一律当没写
    if (key === "signup.credits") {
      out.signupCredits = value
      continue
    }
    if (key === "fx.usdToCny") {
      out.usdToCny = value
      continue
    }
    if (key === "markup.video" || key === "markup.image" || key === "markup.text") {
      out.markup[key.slice("markup.".length) as "video" | "image" | "text"] = value
      continue
    }
    const m = key.match(/^model\.(.+?)\.([A-Za-z]+)(?:\.(.+))?$/)
    if (!m) continue
    const [, modelId, field, tier] = m
    const pricing = out.models[modelId]
    if (!pricing) continue

    if (tier) {
      // 带档位:model.<id>.usdPerSecond.4k —— 只认这个 kind 上真实存在的那张档位表,
      // 而且**只改已有的档**。凭空加一档意味着价目表和模型注册表已经不同步了,
      // 那是配置错误,不该由改价页悄悄补上
      if (field === "usdPerSecond" && pricing.kind === "video" && tier in pricing.usdPerSecond) {
        const next = clonePricing(pricing) as Extract<ModelPricing, { kind: "video" }>
        next.usdPerSecond[tier] = value
        out.models[modelId] = next
      } else if (field === "usdPerSecondWithVideoRef" && pricing.kind === "video" && pricing.videoRef && tier in pricing.videoRef.usdPerSecond) {
        const next = clonePricing(pricing) as Extract<ModelPricing, { kind: "video" }>
        next.videoRef!.usdPerSecond[tier] = value
        out.models[modelId] = next
      } else if (field === "usdPerImage" && pricing.kind === "image" && tier in pricing.usdPerImage) {
        const next = clonePricing(pricing) as Extract<ModelPricing, { kind: "image" }>
        next.usdPerImage[tier] = value
        out.models[modelId] = next
      }
      continue
    }

    // 不带档位的字段包括参考图单价和文本的四个 token 单价。
    if (field === "usdPerRefImage" && pricing.kind === "image" && pricing.usdPerRefImage !== undefined) {
      out.models[modelId] = { ...pricing, usdPerRefImage: value }
      continue
    }
    if (
      pricing.kind === "chat" &&
      (field === "usdPerMTokIn" ||
        field === "usdPerMTokCacheRead" ||
        field === "usdPerMTokCacheWrite" ||
        field === "usdPerMTokOut")
    ) {
      out.models[modelId] = { ...pricing, [field]: value }
    }
  }
  return out
}

/// 美元成本 → 积分(向上取整)。倍率为 0 时恒返回 0,不走取整
function toCredits(costUsd: number, markup: number, usdToCny: number): { credits: number; priceCny: number } {
  if (markup <= 0) return { credits: 0, priceCny: 0 }
  const priceCny = costUsd * usdToCny * markup
  // 去掉浮点运算末尾的误差，避免 810.0000000000001 被多扣一分。
  const rawCredits = Number((priceCny / CREDIT_CNY).toPrecision(15))
  return { credits: Math.ceil(rawCredits), priceCny }
}

/// 挑一个档位的单价。**认不出的档位回落到最贵的那档,不是最便宜的**。
///
/// 什么时候会认不出:价目表和模型注册表漂了(注册表加了新画质档,这边没跟上)。
/// 那种时候宁可标高 —— 标高了用户在按钮上一眼看见、会来问;标低了我们默默倒贴,
/// 而 4K 和 480p 差 11 倍,倒贴一次就是一百块。
function rateFor(table: Record<string, number>, key: string | undefined): number | null {
  const rates = Object.values(table)
  if (rates.length === 0) return null
  if (key && key in table) return table[key]
  return Math.max(...rates)
}

/// 视频报价。时长和画质在调用前就是确定的,所以这个数**就是**最终扣费额,不需要事后对账
export function quoteVideo(
  table: ResolvedPricing,
  input: { modelId: string; durationSec: number; quality?: string; refImages?: number; refVideoSeconds?: number },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "video") return null
  if (!(input.durationSec > 0)) return null

  const refVideoSeconds = input.refVideoSeconds ?? 0
  const reference = refVideoSeconds > 0 ? pricing.videoRef : undefined
  const rate = rateFor(reference?.usdPerSecond ?? pricing.usdPerSecond, input.quality)
  if (rate === null) return null

  // Seedance 的视频参考至少计一份输出时长，Wan 只加上实际输入时长。
  const inputSeconds = reference?.minInputEqualsOutput ? Math.max(refVideoSeconds, input.durationSec) : refVideoSeconds
  let costUsd = rate * (input.durationSec + (reference ? inputSeconds : 0))
  // 部分视频路由按超出免费额度的参考图张数计价。
  if (pricing.extraImage && input.refImages) {
    const extra = Math.max(0, input.refImages - pricing.extraImage.freeCount)
    costUsd += extra * pricing.extraImage.usdEach
  }
  return { costUsd, ...toCredits(costUsd, table.markup.video, table.usdToCny) }
}

/// 图片报价。count 是这次要出几张
export function quoteImage(
  table: ResolvedPricing,
  input: { modelId: string; count?: number; tier?: string; refImages?: number },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "image") return null
  const count = input.count ?? 1
  if (!(count > 0)) return null

  // 未指定分辨率用模型默认档，收到价目表缺项时使用通用的档位回落规则。
  const unit = input.tier
    ? rateFor(pricing.usdPerImage, input.tier)
    : (pricing.usdPerImage[pricing.defaultTier] ?? rateFor(pricing.usdPerImage, undefined))
  if (unit === null || unit === undefined) return null

  const costUsd = unit * count + (pricing.usdPerRefImage ?? 0) * (input.refImages ?? 0)
  return { costUsd, ...toCredits(costUsd, table.markup.image, table.usdToCny) }
}

/// 文本报价。输入**分三档**算:未命中 / 缓存命中 / 写缓存。
///
/// tokensIn 是**输入总数**(含缓存部分,各家 API 的 prompt_tokens 都是这个语义),
/// cacheReadTokens / cacheWriteTokens 是其中的两块。剩下的算未命中。
/// 拿不到细分时(某些供应商不给)退化成「全部按未命中价算」—— 那是保守方向,
/// 宁可多收一点也不要凭空给一个不存在的折扣。
export function quoteText(
  table: ResolvedPricing,
  input: {
    modelId: string
    tokensIn: number
    tokensOut: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
  },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "chat") return null

  const totalIn = Math.max(0, input.tokensIn)
  // 逐层夹住:脏 usage(细分比总数还大)不能算出负的「未命中」token,那会变成负成本
  const cacheRead = Math.min(Math.max(0, input.cacheReadTokens ?? 0), totalIn)
  const cacheWrite = Math.min(Math.max(0, input.cacheWriteTokens ?? 0), totalIn - cacheRead)
  const fresh = totalIn - cacheRead - cacheWrite

  const costUsd =
    (fresh / 1_000_000) * pricing.usdPerMTokIn +
    (cacheRead / 1_000_000) * pricing.usdPerMTokCacheRead +
    (cacheWrite / 1_000_000) * pricing.usdPerMTokCacheWrite +
    (Math.max(0, input.tokensOut) / 1_000_000) * pricing.usdPerMTokOut
  return { costUsd, ...toCredits(costUsd, table.markup.text, table.usdToCny) }
}

/// 积分 → 展示文案。千位加分隔,给人一个「这是笔钱」的量感
export function formatCredits(credits: number): string {
  return credits.toLocaleString("zh-CN")
}

/// 积分 → 「约 ¥x.xx」。标价旁边的副文案,让积分和真钱挂上钩
export function creditsToCny(credits: number): string {
  return (credits * CREDIT_CNY).toFixed(2)
}
