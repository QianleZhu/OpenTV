// 报价的回归测试。这里断言的是**行为**(翻倍、取整、未知模型不兜底),
// 具体价格数字只在少数几条里钉死 —— 上游调价是常态,把每个模型的积分数都写进测试
// 会让「改价」变成「改测试」。

import { describe, expect, it } from "vitest"
import {
  applyOverrides,
  defaultResolvedPricing,
  quoteImage,
  quoteText,
  quoteVideo,
} from "./quote"

const table = defaultResolvedPricing()

describe("视频报价", () => {
  it("15 秒 Seedance 2.0 = 924 积分(¥9.23)", () => {
    // 0.057 $/s × 15s = $0.855 → ×7.2 = ¥6.156 → ×1.5 倍率 = ¥9.234 → 924 积分
    const q = quoteVideo(table, { modelId: "seedance-ref", durationSec: 15 })!
    expect(q.credits).toBe(924)
    expect(q.costUsd).toBeCloseTo(0.855, 4)
  })

  it("时长翻倍,积分翻倍——这就是要让用户看见的那件事", () => {
    const a = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 15 })!
    const b = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 30 })!
    // 成本是严格线性的;积分因为每次**各自向上取整**,可能差 1(ceil(x)×2 ≠ ceil(2x))。
    // 这不是 bug —— 每一单独立进位才是对的,别为了凑整改成先算总数再取整
    expect(b.costUsd).toBeCloseTo(a.costUsd * 2, 6)
    expect(b.credits).toBeGreaterThanOrEqual(a.credits * 2 - 1)
    expect(b.credits).toBeLessThanOrEqual(a.credits * 2)
  })

  it("同样 15 秒,换模型价格不同(2.5 比 2.0 贵)", () => {
    const v20 = quoteVideo(table, { modelId: "seedance-ref", durationSec: 15 })!
    const v25 = quoteVideo(table, { modelId: "seedance-2.5-ref", durationSec: 15 })!
    expect(v25.credits).toBeGreaterThan(v20.credits)
  })

  it("时长为 0 或负数 → null(不是 0 积分)", () => {
    expect(quoteVideo(table, { modelId: "seedance-ref", durationSec: 0 })).toBeNull()
    expect(quoteVideo(table, { modelId: "seedance-ref", durationSec: -5 })).toBeNull()
  })

  it("画质倍数生效", () => {
    const t = applyOverrides(table, {})
    t.models["seedance-ref"] = { kind: "video", usdPerSecond: 0.057, qualityMultiplier: { "4k": 4 } }
    const base = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!
    const uhd = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "4k" })!
    expect(uhd.costUsd).toBeCloseTo(base.costUsd * 4, 6)
  })
})

describe("图片报价", () => {
  it("gpt-image-2 一张 = 22 积分(¥0.216 向上取整)", () => {
    // $0.015 → ¥0.108 → ×2 倍率 = ¥0.216 → 21.6 → **进位** 22
    const q = quoteImage(table, { modelId: "gpt-image-2" })!
    expect(q.credits).toBe(22)
  })

  it("张数线性叠加", () => {
    const one = quoteImage(table, { modelId: "gpt-image-2", count: 1 })!
    const four = quoteImage(table, { modelId: "gpt-image-2", count: 4 })!
    expect(four.costUsd).toBeCloseTo(one.costUsd * 4, 6)
  })

  it("档位价覆盖默认价", () => {
    const def = quoteImage(table, { modelId: "gpt-image-2" })!
    const low = quoteImage(table, { modelId: "gpt-image-2", tier: "low" })!
    const high = quoteImage(table, { modelId: "gpt-image-2", tier: "high" })!
    expect(low.credits).toBeLessThan(def.credits)
    expect(high.credits).toBeGreaterThan(def.credits)
  })

  it("认不出的档位回落默认价,不报错也不算成 0", () => {
    const def = quoteImage(table, { modelId: "gpt-image-2" })!
    const weird = quoteImage(table, { modelId: "gpt-image-2", tier: "ultra" })!
    expect(weird.credits).toBe(def.credits)
  })
})

describe("文本不计费", () => {
  it("积分恒为 0,但成本照记(内部核算要用)", () => {
    const q = quoteText(table, { modelId: "claude-opus-5", tokensIn: 500_000, tokensOut: 200_000 })!
    expect(q.credits).toBe(0)
    expect(q.costUsd).toBeGreaterThan(0)
  })

  it("再长的对话也是 0 积分", () => {
    const q = quoteText(table, { modelId: "gpt-5.6", tokensIn: 50_000_000, tokensOut: 10_000_000 })!
    expect(q.credits).toBe(0)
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
    expect(quoteImage(table, { modelId: "seedance-ref" })).toBeNull()
    expect(quoteVideo(table, { modelId: "gpt-image-2", durationSec: 10 })).toBeNull()
  })
})

describe("线上覆盖", () => {
  it("改单价立即反映到报价", () => {
    const t = applyOverrides(table, { "model.seedance-ref.usdPerSecond": 0.114 }) // 翻倍
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!
    const after = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10 })!
    expect(after.credits).toBe(before.credits * 2)
  })

  it("改汇率和倍率都生效", () => {
    const t = applyOverrides(table, { "fx.usdToCny": 14.4, "markup.video": 3 })
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!
    const after = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10 })!
    expect(after.priceCny).toBeCloseTo(before.priceCny * 4, 6) // 汇率 ×2 × 倍率 ×2
  })

  it("把文本倍率调上去,文本就开始计费(留了这条路,但默认不走)", () => {
    const t = applyOverrides(table, { "markup.text": 2 })
    const q = quoteText(t, { modelId: "claude-opus-5", tokensIn: 1_000_000, tokensOut: 1_000_000 })!
    expect(q.credits).toBeGreaterThan(0)
  })

  it("原表不被改动(applyOverrides 是纯的)", () => {
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!.credits
    applyOverrides(table, { "model.seedance-ref.usdPerSecond": 999 })
    expect(quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!.credits).toBe(before)
  })

  it.each([
    ["负数", { "model.seedance-ref.usdPerSecond": -1 }],
    ["NaN", { "model.seedance-ref.usdPerSecond": Number.NaN }],
    ["认不出的键", { "随便写的": 5 }],
    ["没登记的模型", { "model.没这个.usdPerSecond": 5 }],
    ["kind 上不存在的字段", { "model.seedance-ref.usdPerImage": 99 }],
  ])("脏覆盖(%s)被忽略,整张表不崩", (_label, bad) => {
    const t = applyOverrides(table, bad as Record<string, number>)
    const q = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10 })
    expect(q).not.toBeNull()
    expect(q!.credits).toBe(quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!.credits)
  })
})

describe("毛利", () => {
  it("售价始终高于成本——倍率配错成 <1 会亏,这条盯着", () => {
    for (const [modelId, sec] of [
      ["seedance-ref", 15],
      ["seedance-2.5-ref", 30],
      ["minimax-h3-ref", 15],
      ["kling-o3-ref", 10],
    ] as const) {
      const q = quoteVideo(table, { modelId, durationSec: sec })!
      expect(q.priceCny).toBeGreaterThan(q.costUsd * table.usdToCny)
    }
  })
})
