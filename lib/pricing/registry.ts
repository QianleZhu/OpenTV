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
// ## ⚠️ 同一个 URL,登录与否价格不同
// 模型页底下那句 "Logged-in users can view grouped live pricing in the console" 是认真的:
// **登录后看到的是你账号的实际费率**。Seedance 2.0 实测每一档整齐地便宜
// **22/27 = 18.52%**(720p 未登录 13.5 cr / $0.199,登录后 11 cr / $0.162)。
// 这里 seedance-ref 取的是**账号价**(那才是我们的真实成本);
// 其余三个视频模型是未登录读的**公开价**,很可能也偏高 ——
// **要坐实只有一条路:跑一次真实生成,看控制台实际扣了多少 credits。**
//
// ## ⚠️ 取价踩过两次坑,都是「拿错了那一行」
// 一张费率卡上有 **MODE 页签(T2V / I2V / R2V / Video Edit)× 画质档 × 有无视频输入**,
// 十几行价格。取错行不会报错,只会安静地算错钱。已经错过两次:
//   ① 拿了定价页首屏那个「from $0.057」—— 那是**最便宜那一行**(480p + 视频输入口径),
//      不是我们用的那行。按它收,一条 15 秒 4K 要倒贴一百块。
//   ② 换成费率卡之后又拿了 **T2V/I2V** 那张表($0.199/秒)—— 我们走的是 **R2V**,
//      真实是 $0.162/秒,把每档都标高了约 21%。
//
// **认准这一行**:MODE = 我们实际调的那个端点,且「**no video input**」(我们传的是参考图),
// 计价口径 /output sec。四个视频模型在产品里都是参考图生视频
// (Seedance/MiniMax 走 reference-to-video,Kling 走 image-to-video)。
//
// ## ⚠️ 画质档必须逐档列价,不能用「均价 × 系数」
//   · Seedance 2.0 R2V:480p $0.076 → 4K $0.825,**差 11 倍**
//   · Kling O3:720p $0.080 → 4K $0.398,差 5 倍
//
// ## 这些数字从哪来
// 2026-08-10 抄自各模型的费率卡。**会漂**,所以线上真正生效的是 PricingOverride 表
// (lib/pricing/store.ts),这里只是代码默认值 —— 和 PromptOverride 同一套路子:
// 改价立即生效,不用发版。verified: false 的是还没在卡片上逐行核对过的,管理页会标红。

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
  /// 画质档 → 每秒美元(**无视频参考**时,按输出秒计)。
  /// 键要和 model-registry 的 videoQualities 对得上
  usdPerSecond: Record<string, number>
  /// 画质档 → 每秒美元(**带视频参考**时)。⚠️ 这一档的口径是 **input + output 秒**,
  /// 也就是参考视频本身的时长也要计费。
  ///
  /// **目前不用它扣费**,原因是扣费发生在提交任务时,那会儿我们不知道参考视频有多长
  /// (只有 URL)。去量一次时长要多一次网络往返,而算下来不值:
  ///   Seedance 2.0 720p、输出 15 秒 —— 按无视频参考价收 15×$0.162 = $2.43;
  ///   实际若参考视频 R 秒,成本是 (15+R)×$0.099。R≈9.5 秒时正好打平,
  ///   R 更短我们略赚、更长略亏,而产品把参考素材统一截到 15 秒(lib/media/trim.ts),
  ///   最坏情况 (15+15)×$0.099 = $2.97,在一单 ¥26 的售价里差 $0.54。
  /// 留着这份数据是为了将来真要精确计费时不用再查一遍卡片。
  usdPerSecondWithVideoRef?: Record<string, number>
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
      // R2V「图片/音频参考 · 输出秒」四行,取**登录后的账号价**(见下方 note)
      usdPerSecond: { "480p": 0.075, "720p": 0.162, "1080p": 0.404, "4k": 0.825 },
      // 同一张表的「视频参考」四行,口径是 input + output 秒
      usdPerSecondWithVideoRef: { "480p": 0.046, "720p": 0.099, "1080p": 0.246, "4k": 0.51 },
    },
    verified: true,
    note: "模型页 Standard 表「Reference-to-Video · 图片/音频参考 · 输出秒」,**登录态**读数。⚠️ 未登录读同一个 URL 会得到高 22.7% 的公开价(720p $0.199 / 13.5 cr):0.092/0.199/0.496/1.012。账号价 = 我们的真实成本,所以按它定;若优惠取消,毛利从 1.5× 掉到约 1.22×(仍为正),那时在 /pricing 上改回公开价",
  },
  {
    modelId: "seedance-2.5-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.136, "720p": 0.293 },
    },
    verified: true,
    note: "R2V「图片/音频参考 · 输出秒」逐行核对。⚠️ **未登录读数 = 公开价**;Seedance 2.0 实测账号价比公开价低 22.7%,这个模型很可能同样低,跑一次真实生成对一下控制台扣费即可改",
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
    note: "R2V「图片/音频参考 · 输出秒」逐行核对,已含官方价 −5%。卡片另注明:失败/过期/被拒的任务上游全额退款。⚠️ **未登录读数 = 公开价**,账号价可能更低(同 Seedance 2.0)",
  },
  {
    modelId: "kling-o3-ref",
    pricing: {
      // 我们走 image-to-video 端点、且不开声音(注册表 videoAudio: false),所以取「no sound」三行。
      // 开声音会贵:720p+sound $0.106、1080p+sound $0.133(4K 不分有无声音)
      kind: "video",
      usdPerSecond: { "720p": 0.08, "1080p": 0.106, "4k": 0.398 },
    },
    verified: true,
    note: "I2V 页签逐行核对:model id 就是 kling-o3-image-to-video,价格与 T2V 同表。我们不开声音(注册表 videoAudio: false),取「no sound」三行。⚠️ **未登录读数 = 公开价**,账号价可能更低(同 Seedance 2.0)",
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
