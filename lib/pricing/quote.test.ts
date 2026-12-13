// 报价的回归测试。这里断言的是**行为**(逐档计价、翻倍、取整、未知模型不兜底),
// 具体价格数字只在少数几条里钉死 —— 上游调价是常态,把每个模型的积分数都写进测试
// 会让「改价」变成「改测试」。

import { describe, expect, it } from "vitest"
import { MODEL_REGISTRY, imageResolutions, videoQualities } from "@/lib/ai/model-registry"
import {
  applyOverrides,
  defaultResolvedPricing,
  quoteImage,
  quoteText,
  quoteVideo,
} from "./quote"

const table = defaultResolvedPricing()

describe("视频报价", () => {
  it("15 秒 720p Seedance 2.0 Mini 按输出秒报价", () => {
    const q = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 15, quality: "720p" })!
    expect(q.credits).toBe(648)
    expect(q.costUsd).toBeCloseTo(0.6, 4)
  })

  it("Seedance 2.5 的 4K 单独计价", () => {
    const sd = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 15, quality: "480p" })!
    const uhd = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 15, quality: "4k" })!
    expect(uhd.costUsd).toBeCloseTo(17.73)
    expect(uhd.costUsd / sd.costUsd).toBeGreaterThan(8)
  })

  it("时长翻倍,成本翻倍——这就是要让用户看见的那件事", () => {
    const a = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 15, quality: "720p" })!
    const b = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 30, quality: "720p" })!
    // 成本是严格线性的;积分因为每次**各自向上取整**,可能差 1(ceil(x)×2 ≠ ceil(2x))。
    // 这不是 bug —— 每一单独立进位才是对的,别为了凑整改成先算总数再取整
    expect(b.costUsd).toBeCloseTo(a.costUsd * 2, 6)
    expect(b.credits).toBeGreaterThanOrEqual(a.credits * 2 - 1)
    expect(b.credits).toBeLessThanOrEqual(a.credits * 2)
  })

  it("时长为 0 或负数 → null(不是 0 积分)", () => {
    expect(quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 0 })).toBeNull()
    expect(quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: -5 })).toBeNull()
  })

  it("**认不出的画质档回落到最贵的那档,不是最便宜的**", () => {
    // 价目表和模型注册表漂了的时候(注册表加了新档,这边没跟上),
    // 标高了用户一眼看见会来问;标低了我们默默倒贴
    const unknown = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "8k" })!
    const uhd = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    expect(unknown.credits).toBe(uhd.credits)
  })

  it("不传画质也回落到最贵档(同一个理由)", () => {
    const none = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10 })!
    const uhd = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    expect(none.credits).toBe(uhd.credits)
  })

  it("视频参考按模型规则计算：Seedance 至少计一份输出时长，Wan 累加实际输入", () => {
    const mini = { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" }
    expect(quoteVideo(table, { ...mini, refVideoSeconds: 3 })!.costUsd).toBeCloseTo(0.5)
    expect(quoteVideo(table, { ...mini, refVideoSeconds: 12 })!.costUsd).toBeCloseTo(0.55)
    expect(quoteVideo(table, { ...mini, modelId: "wan-3.0-ref", refVideoSeconds: 3 })!.costUsd).toBeCloseTo(0.975)
  })

  it("Wan 3.0 的整分报价不会因浮点误差多收一分", () => {
    expect(quoteVideo(table, { modelId: "wan-3.0-ref", durationSec: 10, quality: "720p" })?.credits).toBe(810)
  })

  it("Seedance Mini 的免费参考图不增加费用", () => {
    const a = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p", refImages: 1 })!
    const b = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p", refImages: 9 })!
    expect(b.costUsd).toBeCloseTo(a.costUsd, 6)
  })
})

describe("图片报价", () => {
  it("Seedream 默认档一张 = 22 积分(¥0.216 向上取整)", () => {
    // $0.015 → ¥0.108 → ×2 倍率 = ¥0.216 → 21.6 → **进位** 22
    const q = quoteImage(table, { modelId: "seedream-5.0-flash" })!
    expect(q.credits).toBe(22)
  })

  it("Nano Banana 3 按所选输出分辨率和输入图收费", () => {
    const q = quoteImage(table, { modelId: "nano-banana-3", tier: "4K", refImages: 3 })!
    expect(q.costUsd).toBeCloseTo(0.103 + 3 * 0.0016)
  })

  it("张数线性叠加", () => {
    const one = quoteImage(table, { modelId: "seedream-5.0-flash", count: 1 })!
    const four = quoteImage(table, { modelId: "seedream-5.0-flash", count: 4 })!
    expect(four.costUsd).toBeCloseTo(one.costUsd * 4, 6)
  })

  it("档位价覆盖默认价", () => {
    const def = quoteImage(table, { modelId: "nano-banana-3" })!
    const high = quoteImage(table, { modelId: "nano-banana-3", tier: "4K" })!
    expect(high.credits).toBeGreaterThan(def.credits)
  })

  it("显式传了认不出的档位 → 回落最贵档(和视频同一个理由)", () => {
    const high = quoteImage(table, { modelId: "nano-banana-3", tier: "8K" })!
    const weird = quoteImage(table, { modelId: "nano-banana-3", tier: "ultra" })!
    expect(weird.credits).toBe(high.credits)
  })
})

describe("文本按 token 计费", () => {
  it("长会话按默认模型的输入、输出价计费", () => {
    const q = quoteText(table, { modelId: "doubao-seed-2-1-lite", tokensIn: 500_000, tokensOut: 50_000 })!
    expect(q.costUsd).toBeCloseTo(0.0709)
    expect(q.credits).toBe(77)
  })

  it("输入输出分别计价(输出比输入贵)", () => {
    const inOnly = quoteText(table, { modelId: "doubao-seed-2-1-lite", tokensIn: 1_000_000, tokensOut: 0 })!
    const outOnly = quoteText(table, { modelId: "doubao-seed-2-1-lite", tokensIn: 0, tokensOut: 1_000_000 })!
    expect(outOnly.costUsd).toBeGreaterThan(inOnly.costUsd)
  })

  it("对缓存命中部分单独报价", () => {
    const usage = { tokensIn: 500_000, tokensOut: 50_000 }
    const allFresh = quoteText(table, { modelId: "doubao-seed-2-1-lite", ...usage })!
    // 40 万命中、10 万未命中(多轮对话的典型样子)
    const mostlyCached = quoteText(table, {
      modelId: "doubao-seed-2-1-lite",
      ...usage,
      cacheReadTokens: 400_000,
    })!
    expect(mostlyCached.costUsd).toBeCloseTo(0.0377, 4)
    expect(allFresh.costUsd).toBeGreaterThan(mostlyCached.costUsd)
  })

  it("缓存写入可设置独立费率", () => {
    const base = { modelId: "doubao-seed-2-1-lite", tokensIn: 100_000, tokensOut: 0 }
    const updated = applyOverrides(table, { "model.doubao-seed-2-1-lite.usdPerMTokCacheWrite": 0.2 })
    const written = quoteText(updated, { ...base, cacheWriteTokens: 100_000 })!
    expect(written.costUsd).toBeCloseTo(0.02)
  })

  it("脏 usage(细分比总数还大)不能算出负成本", () => {
    const q = quoteText(table, {
      modelId: "doubao-seed-2-1-lite",
      tokensIn: 1_000,
      tokensOut: 0,
      cacheReadTokens: 999_999,
      cacheWriteTokens: 999_999,
    })!
    expect(q.costUsd).toBeGreaterThan(0)
    // 全部按命中价:1000 × $0.023/1M
    expect(q.costUsd).toBeCloseTo((1_000 / 1_000_000) * 0.023, 8)
  })

  it("不传细分 = 全按未命中价(保守方向,不凭空给折扣)", () => {
    const a = quoteText(table, { modelId: "doubao-seed-2-1-lite", tokensIn: 100_000, tokensOut: 0 })!
    const b = quoteText(table, {
      modelId: "doubao-seed-2-1-lite",
      tokensIn: 100_000,
      tokensOut: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })!
    expect(a.costUsd).toBeCloseTo(b.costUsd, 8)
  })

  it("再小的用量也至少收 1 分(向上取整的必然结果,不是 bug)", () => {
    const q = quoteText(table, { modelId: "deepseek-v4.1-flash", tokensIn: 1, tokensOut: 1 })!
    expect(q.credits).toBe(1)
  })

  it("负数 token 当 0(别让脏 usage 变成负账)", () => {
    const q = quoteText(table, { modelId: "doubao-seed-2-1-lite", tokensIn: -100, tokensOut: -100 })!
    expect(q.costUsd).toBe(0)
    expect(q.credits).toBe(0)
  })

  it("把 markup.text 调回 0 就是「文本免费」—— 旧行为这条路仍然通", () => {
    const t = applyOverrides(table, { "markup.text": 0 })
    const q = quoteText(t, { modelId: "doubao-seed-2-1-lite", tokensIn: 50_000_000, tokensOut: 10_000_000 })!
    expect(q.credits).toBe(0)
    expect(q.costUsd).toBeGreaterThan(0) // 成本照算,只是不收
  })
})

describe("没登记的模型 → null,**不兜底成 0**", () => {
  // 悄悄免费比报错难查一百倍:线上白送几个月都不一定有人发现
  it.each([
    ["视频", () => quoteVideo(table, { modelId: "不存在的模型", durationSec: 10 })],
    ["图片", () => quoteImage(table, { modelId: "不存在的模型" })],
    ["文本", () => quoteText(table, { modelId: "不存在的模型", tokensIn: 1, tokensOut: 1 })],
  ])("%s", (_label, fn) => {
    expect(fn()).toBeNull()
  })

  it("拿视频模型去问图片价 → null(kind 对不上)", () => {
    expect(quoteImage(table, { modelId: "seedance-2.0-mini-ref" })).toBeNull()
    expect(quoteVideo(table, { modelId: "seedream-5.0-flash", durationSec: 10 })).toBeNull()
  })
})

describe("线上覆盖", () => {
  it("改某一档的单价立即反映到报价,**不影响其它档**", () => {
    const t = applyOverrides(table, { "model.seedance-2.0-mini-ref.usdPerSecond.720p": 0.08 }) // 翻倍
    const before = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    const after = quoteVideo(t, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    expect(after.costUsd).toBeCloseTo(before.costUsd * 2, 6)

    const sdBefore = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "480p" })!
    const sdAfter = quoteVideo(t, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "480p" })!
    expect(sdAfter.credits).toBe(sdBefore.credits)
  })

  it("改图片档位价", () => {
    const t = applyOverrides(table, { "model.nano-banana-3.usdPerImage.1K": 0.062 })
    const before = quoteImage(table, { modelId: "nano-banana-3" })!
    const after = quoteImage(t, { modelId: "nano-banana-3" })!
    expect(after.costUsd).toBeCloseTo(before.costUsd * 2, 6)
  })

  it("改汇率和倍率都生效", () => {
    const t = applyOverrides(table, { "fx.usdToCny": 14.4, "markup.video": 3 })
    const before = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    const after = quoteVideo(t, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!
    expect(after.priceCny).toBeCloseTo(before.priceCny * 4, 6) // 汇率 ×2 × 倍率 ×2
  })

  it("原表不被改动(applyOverrides 是纯的)", () => {
    const before = quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!.credits
    applyOverrides(table, { "model.seedance-2.0-mini-ref.usdPerSecond.720p": 999 })
    expect(
      quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!.credits,
    ).toBe(before)
  })

  it.each([
    ["负数", { "model.seedance-2.0-mini-ref.usdPerSecond.720p": -1 }],
    ["NaN", { "model.seedance-2.0-mini-ref.usdPerSecond.720p": Number.NaN }],
    ["认不出的键", { 随便写的: 5 }],
    ["没登记的模型", { "model.没这个.usdPerSecond.720p": 5 }],
    ["kind 上不存在的字段", { "model.seedance-2.0-mini-ref.usdPerImage.720p": 99 }],
    ["模型没有的档位(不凭空加档)", { "model.seedance-2.0-mini-ref.usdPerSecond.4k": 99 }],
  ])("脏覆盖(%s)被忽略,整张表不崩", (_label, bad) => {
    const t = applyOverrides(table, bad as Record<string, number>)
    const q = quoteVideo(t, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })
    expect(q).not.toBeNull()
    expect(q!.credits).toBe(
      quoteVideo(table, { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p" })!.credits,
    )
  })

  it("凭空加档真的没被加进去(否则 4K 会突然变成可选)", () => {
    const t = applyOverrides(table, { "model.seedance-2.0-mini-ref.usdPerSecond.4k": 99 })
    const p = t.models["seedance-2.0-mini-ref"] as { usdPerSecond: Record<string, number> }
    expect(Object.keys(p.usdPerSecond).sort()).toEqual(["480p", "720p"])
  })
})

describe("模型与价格", () => {
  it("每个启用模型都有价格，且画质选项与价格逐档对应", () => {
    for (const model of MODEL_REGISTRY) {
      const pricing = table.models[model.id]
      expect(pricing.kind).toBe(model.capability)
      if (pricing.kind === "video") {
        const tiers = videoQualities(model.id)
        expect(Object.keys(pricing.usdPerSecond)).toEqual(tiers)
        expect(Object.keys(pricing.videoRef!.usdPerSecond)).toEqual(tiers)
        for (const quality of tiers) {
          const q = quoteVideo(table, { modelId: model.id, durationSec: 15, quality })!
          expect(q.priceCny).toBeGreaterThan(q.costUsd * table.usdToCny)
        }
      } else if (pricing.kind === "image") {
        expect(Object.keys(pricing.usdPerImage)).toEqual(imageResolutions(model.id))
      }
    }
  })

  it("修改视频参考价只影响带参考视频的报价", () => {
    const ref = { modelId: "seedance-2.0-mini-ref", durationSec: 10, quality: "720p", refVideoSeconds: 3 }
    const updated = applyOverrides(table, { "model.seedance-2.0-mini-ref.usdPerSecondWithVideoRef.720p": 0.05 })
    expect(quoteVideo(updated, ref)!.costUsd).toBeCloseTo(1)
    expect(quoteVideo(table, ref)!.costUsd).toBeCloseTo(0.5)
    expect(quoteVideo(updated, { ...ref, refVideoSeconds: 0 })!.costUsd).toBeCloseTo(0.4)
  })
})
