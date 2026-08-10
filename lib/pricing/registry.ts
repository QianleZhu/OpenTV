// 积分定价的**唯一事实源**:上游单价 + 倍率 + 汇率。纯数据 + 纯函数,客户端也能 import
// (按钮上要实时标价,详见 quote.ts 的头注)。
//
// ## 为什么积分不是「一次生成 = 1 分」
// Seedance 2.5 跑 4 秒和跑 30 秒差 7.5 倍。一口价会让长视频亏死、短视频宰客,
// 而且用户永远学不会「时长和画质是要花钱的」。所以积分是**钱的单位**,不是次数的单位。
//
// ## 单位
// 1 积分 = ¥0.01(1 分钱)。这个比例沿用 lib/mock/app-data.ts 里的充值档(10000 积分 / ¥100)。
// 内部一律整数积分,扣费时**向上取整** —— 不留小数就不会有对不上的分币。
//
// ## 文本为什么不计费
// 产品的成本纪律是「剧本阶段免费,反复改到满意再往下走」(见 CLAUDE.md),
// 闸门卡在「即将花更多钱」之前。对聊天计费 = 给我们最希望用户多做的那件事装计价器,
// 而文本占总成本不到 1%。所以文本单价照记(内部成本核算、防滥用),但 markup.text = 0,
// 扣费恒为 0。
//
// ## ⚠️ 画质档必须逐档列价,不能用「均价 × 系数」
// 2026-08-10 逐个点开费率卡核对过,教训很硬:
//   · Seedance 2.0 参考图生视频:480p $0.092 → 4K $1.012,**差 11 倍**
//   · Kling O3:720p $0.080 → 4K $0.398,差 5 倍
// 一开始我按定价页首屏那个数字(Seedance 2.0 = $0.057/秒)建的表 —— 那是「from」价,
// 是**最便宜那档**(480p、而且是视频参考的 input+output 口径),不是我们实际用的那档。
// 按它收费,一条 15 秒 4K 我们要倒贴一百块。
//
// ## 我们实际用哪一档
// 四个视频模型在产品里都是**参考图生视频**(Kling 走 image-to-video 端点),
// 参考物是图片,所以计费口径是**输出秒数**。若将来接「参考视频」,口径会变成
// input + output,单价也是另一行 —— 那时要在这里加一档,别直接套用。
//
// ## 这些数字从哪来
// 2026-08-10 抄自各模型的费率卡。**会漂**,所以线上真正生效的是 PricingOverride 表
// (lib/pricing/store.ts),这里只是代码默认值 —— 和 PromptOverride 同一套路子:
// 改价立即生效,不用发版。

import type { ModelCapability } from "@/lib/ai/model-registry"

/// 1 积分值多少人民币。改这个等于改所有价格,基本不该动
export const CREDIT_CNY = 0.01

/// 全局旋钮。都能被 PricingOverride 覆盖(键见 CONFIG_KEYS)
export const PRICING_CONFIG = {
  /// 美元兑人民币。**往保守了设**:汇率反向跑动会直接吃掉毛利
  usdToCny: 7.2,
  /// 售价 ÷ 我们的上游成本。倍率里包含的不只是利润:
  /// 失败重试 3 次(上游按次收)、OSS 转存与存储、轮询与渲染,都摊在这儿
  markup: {
    video: 1.5,
    image: 2.0,
    /// 0 = 不计费(不是「免费送」,是压根不进扣费流程)
    text: 0,
  },
} as const

export type PricingKind = Extract<ModelCapability, "chat" | "image" | "video">

/// 视频:按输出秒计价,**每个画质档一个单价**
export type VideoPricing = {
  kind: "video"
  /// 画质档 → 每秒美元。键要和 model-registry 的 videoQualities 对得上
  usdPerSecond: Record<string, number>
  /// 参考图超过 freeCount 张之后,每多一张加钱(目前只有 MiniMax H3 这样收)
  extraImage?: { freeCount: number; usdEach: number }
}

/// 图片:按张计价,**每个档位一个单价**
export type ImagePricing = {
  kind: "image"
  /// 档位 → 每张美元
  usdPerImage: Record<string, number>
  /// 不显式指定档位时用哪一档。今天两个生图调用点都不传档位,走的就是这个
  defaultTier: string
}

/// 文本:按 token 计价(只记成本,不扣积分)
export type TextPricing = {
  kind: "chat"
  usdPerMTokIn: number
  usdPerMTokOut: number
}

export type ModelPricing = VideoPricing | ImagePricing | TextPricing

export type PricingEntry = {
  /// 规范模型 id(lib/ai/model-registry.ts 的 id)。**不用供应商 id** ——
  /// 定价是我们的商业事实,而供应商 id 会换(Kling 那个换过两次)
  modelId: string
  pricing: ModelPricing
  /// 数字是不是在费率卡上逐行核对过。false 的会在管理页标红
  verified: boolean
  /// 出处 / 存疑点,展示在管理页
  note?: string
}

export const PRICING_REGISTRY: PricingEntry[] = [
  // ── 视频 ──(2026-08-10 逐个点开费率卡抄的,取「参考图生视频 / 输出秒」那一档)
  {
    modelId: "seedance-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.092, "720p": 0.199, "1080p": 0.496, "4k": 1.012 },
    },
    verified: true,
    note: "费率卡 2026-08-10「Reference-to-Video · 图片/音频参考 · 输出秒」。音频不额外收费。4K 是 480p 的 11 倍",
  },
  {
    modelId: "seedance-2.5-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.136, "720p": 0.293 },
    },
    verified: true,
    note: "费率卡 2026-08-10「Reference-to-Video · 图片/音频参考 · 输出秒」。只有 480p/720p 两档,和注册表一致",
  },
  {
    modelId: "minimax-h3-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "768p": 0.076, "2k": 0.123 },
      // 前 5 张参考图含在里面,第 6 张起每张 $0.038。我们最多允许 9 张 → 最多多花 $0.152
      extraImage: { freeCount: 5, usdEach: 0.038 },
    },
    verified: true,
    note: "费率卡 2026-08-10「Reference-to-Video · 图片/音频参考 · 输出秒」,已含官方价 −5%",
  },
  {
    modelId: "kling-o3-ref",
    pricing: {
      // 我们走 image-to-video 端点、且不开声音(注册表 videoAudio: false),
      // 所以取「无声」那几行。⚠️ 费率卡只完整列了 text-to-video 的表,
      // image-to-video 单列没给 —— 这里假设与 T2V 同价
      kind: "video",
      usdPerSecond: { "720p": 0.08, "1080p": 0.106, "4k": 0.398 },
    },
    verified: false,
    note: "取自费率卡的 text-to-video「无声」档($0.080/$0.106/$0.398);**image-to-video 单列未公布,是假设同价**。上线收钱前点开 I2V 页签核对",
  },

  // ── 图片 ──
  {
    modelId: "gpt-image-2",
    pricing: {
      kind: "image",
      // 它是按 token 计费的,单张价随尺寸/质量在 $0.0017–0.818 之间浮动。
      // 我们今天不下发档位,拿到的是 1K/中等质量那一档
      usdPerImage: { low: 0.0017, medium: 0.015, high: 0.06 },
      defaultTier: "medium",
    },
    verified: true,
    note: "费率卡 2026-08-10:1K 默认档约 $0.015/张。按 token 计费,低质≈中等的 0.11 倍、高质≈4 倍",
  },
  {
    modelId: "nano-banana-pro",
    pricing: {
      kind: "image",
      usdPerImage: { "1K": 0.126, "2K": 0.126, "4K": 0.224 },
      defaultTier: "1K",
    },
    verified: true,
    note: "费率卡 2026-08-10:1K/2K $0.126、4K $0.224。参考图另计 $0.0011/张(太小,没建模)",
  },

  // ── 文本 ──(markup.text = 0,这些数字只用于内部成本核算,不扣用户积分)
  { modelId: "gpt-5.6", pricing: { kind: "chat", usdPerMTokIn: 1.25, usdPerMTokOut: 10 }, verified: false, note: "未核实(文本不计费,只影响内部成本核算)" },
  { modelId: "claude-opus-5", pricing: { kind: "chat", usdPerMTokIn: 5, usdPerMTokOut: 25 }, verified: false, note: "未核实(文本不计费)" },
  { modelId: "claude-sonnet-5", pricing: { kind: "chat", usdPerMTokIn: 3, usdPerMTokOut: 15 }, verified: false, note: "未核实(文本不计费)" },
  { modelId: "gemini-3.1-pro", pricing: { kind: "chat", usdPerMTokIn: 1.25, usdPerMTokOut: 10 }, verified: false, note: "未核实(文本不计费)" },
  { modelId: "gemini-3.5-flash", pricing: { kind: "chat", usdPerMTokIn: 0.3, usdPerMTokOut: 2.5 }, verified: false, note: "未核实(文本不计费)" },
  { modelId: "deepseek-v4-flash", pricing: { kind: "chat", usdPerMTokIn: 0.28, usdPerMTokOut: 0.42 }, verified: false, note: "未核实(文本不计费)" },
]

const BY_ID = new Map(PRICING_REGISTRY.map((e) => [e.modelId, e]))

/// 查一个模型的定价条目。没登记就返回 undefined —— 调用方必须显式处理,
/// **不要兜底成 0**:悄悄免费比报错难查得多
export function pricingEntry(modelId: string): PricingEntry | undefined {
  return BY_ID.get(modelId)
}

// ── 覆盖键 ──
// 形状:model.<规范id>.<字段路径> / fx.usdToCny / markup.<video|image|text>
// 字段路径可以带一层档位,如 model.seedance-ref.usdPerSecond.4k。
// 和 PromptOverride 一样是「一个字符串键 → 一个值」,管理页照着注册表渲染。

export const CONFIG_KEYS = {
  usdToCny: "fx.usdToCny",
  markupVideo: "markup.video",
  markupImage: "markup.image",
  markupText: "markup.text",
} as const

/// 某个模型某个字段(可含档位)的覆盖键
export function modelPriceKey(modelId: string, field: string): string {
  return `model.${modelId}.${field}`
}

/// 一个定价条目上「可以被改价」的字段(管理页据此渲染输入框)
export function priceFields(pricing: ModelPricing): { field: string; label: string; value: number }[] {
  switch (pricing.kind) {
    case "video":
      return Object.entries(pricing.usdPerSecond).map(([quality, value]) => ({
        field: `usdPerSecond.${quality}`,
        label: `${quality} 每秒(美元)`,
        value,
      }))
    case "image":
      return Object.entries(pricing.usdPerImage).map(([tier, value]) => ({
        field: `usdPerImage.${tier}`,
        label: `${tier} 每张(美元)`,
        value,
      }))
    case "chat":
      return [
        { field: "usdPerMTokIn", label: "输入 / 百万 token(美元)", value: pricing.usdPerMTokIn },
        { field: "usdPerMTokOut", label: "输出 / 百万 token(美元)", value: pricing.usdPerMTokOut },
      ]
  }
}
