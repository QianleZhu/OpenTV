// 报价:上游美元成本 → 人民币 → 积分。**纯函数,不碰数据库**。
//
// 为什么要能在客户端跑:视频节点上改时长/画质/模型时,价格必须**当场**变
// (15s → 30s 从 1380 跳到 2750 才叫「看得见」)。每改一下打一次接口既慢又抖,
// 所以客户端拿一份「已解析的价目表」(含线上覆盖),自己算。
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
  usdToCny: number
  markup: { video: number; image: number; text: number }
  models: Record<string, ModelPricing>
}

export type Quote = {
  /// 要扣的积分(整数,已向上取整)。文本恒为 0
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
    usdToCny: PRICING_CONFIG.usdToCny,
    markup: { ...PRICING_CONFIG.markup },
    models,
  }
}

/// 把「键 → 数值」的覆盖叠到默认值上。键的形状见 registry.ts 的 CONFIG_KEYS / modelPriceKey。
/// 认不出的键**直接忽略**:管理页删过的字段、手改坏的行,不该让整张表崩掉
export function applyOverrides(
  base: ResolvedPricing,
  overrides: Record<string, number>,
): ResolvedPricing {
  const out: ResolvedPricing = {
    usdToCny: base.usdToCny,
    markup: { ...base.markup },
    models: { ...base.models },
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Number.isFinite(value) || value < 0) continue // 负价 / NaN 一律当没写
    if (key === "fx.usdToCny") {
      out.usdToCny = value
      continue
    }
    if (key === "markup.video" || key === "markup.image" || key === "markup.text") {
      out.markup[key.slice("markup.".length) as "video" | "image" | "text"] = value
      continue
    }
    const m = key.match(/^model\.(.+)\.([A-Za-z]+)$/)
    if (!m) continue
    const [, modelId, field] = m
    const pricing = out.models[modelId]
    if (!pricing) continue
    // 只认这个 kind 上真实存在的字段 —— 往 video 上塞 usdPerImage 是配置错误,不是新功能
    if (!(field in pricing)) continue
    out.models[modelId] = { ...pricing, [field]: value } as ModelPricing
  }
  return out
}

/// 美元成本 → 积分(向上取整)。倍率为 0 时恒返回 0,不走取整
function toCredits(costUsd: number, markup: number, usdToCny: number): { credits: number; priceCny: number } {
  if (markup <= 0) return { credits: 0, priceCny: 0 }
  const priceCny = costUsd * usdToCny * markup
  return { credits: Math.ceil(priceCny / CREDIT_CNY), priceCny }
}

/// 视频报价。时长和画质在调用前就是确定的,所以这个数**就是**最终扣费额,不需要事后对账
export function quoteVideo(
  table: ResolvedPricing,
  input: { modelId: string; durationSec: number; quality?: string },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "video") return null
  if (!(input.durationSec > 0)) return null
  const multiplier = (input.quality && pricing.qualityMultiplier?.[input.quality]) || 1
  const costUsd = pricing.usdPerSecond * input.durationSec * multiplier
  return { costUsd, ...toCredits(costUsd, table.markup.video, table.usdToCny) }
}

/// 图片报价。count 是这次要出几张
export function quoteImage(
  table: ResolvedPricing,
  input: { modelId: string; count?: number; tier?: string },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "image") return null
  const count = input.count ?? 1
  if (!(count > 0)) return null
  const unit = (input.tier && pricing.usdByTier?.[input.tier]) || pricing.usdPerImage
  const costUsd = unit * count
  return { costUsd, ...toCredits(costUsd, table.markup.image, table.usdToCny) }
}

/// 文本报价。**credits 恒为 0**(markup.text = 0),返回 costUsd 是为了内部成本核算
export function quoteText(
  table: ResolvedPricing,
  input: { modelId: string; tokensIn: number; tokensOut: number },
): Quote | null {
  const pricing = table.models[input.modelId]
  if (!pricing || pricing.kind !== "chat") return null
  const costUsd =
    (Math.max(0, input.tokensIn) / 1_000_000) * pricing.usdPerMTokIn +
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
