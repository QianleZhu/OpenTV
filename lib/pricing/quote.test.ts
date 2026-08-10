// 报价的回归测试。这里断言的是**行为**(逐档计价、翻倍、取整、未知模型不兜底),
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
  it("15 秒 720p Seedance 2.0 = 3224 积分(¥32.24)", () => {
    // 公开价 $0.199/s × 15s = $2.985 → ×7.2 = ¥21.492 → ×1.5 倍率 = ¥32.238 → 3224 积分
    const q = quoteVideo(table, { modelId: "seedance-ref", durationSec: 15, quality: "720p" })!
    expect(q.credits).toBe(3224)
    expect(q.costUsd).toBeCloseTo(2.985, 4)
  })

  it("**画质档差价极大** —— 4K 是 480p 的 11 倍,不能用一个均价糊过去", () => {
    const sd = quoteVideo(table, { modelId: "seedance-ref", durationSec: 15, quality: "480p" })!
    const uhd = quoteVideo(table, { modelId: "seedance-ref", durationSec: 15, quality: "4k" })!
    expect(uhd.costUsd / sd.costUsd).toBeCloseTo(11, 0)
    // 一条 15 秒 4K 的上游成本 $15.2(≈¥109)—— 早期按 $0.057 flat 收会倒贴一百多,这条盯着
    expect(uhd.costUsd).toBeGreaterThan(15)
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
    expect(quoteVideo(table, { modelId: "seedance-ref", durationSec: 0 })).toBeNull()
    expect(quoteVideo(table, { modelId: "seedance-ref", durationSec: -5 })).toBeNull()
  })

  it("**认不出的画质档回落到最贵的那档,不是最便宜的**", () => {
    // 价目表和模型注册表漂了的时候(注册表加了新档,这边没跟上),
    // 标高了用户一眼看见会来问;标低了我们默默倒贴
    const unknown = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "8k" })!
    const uhd = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "4k" })!
    expect(unknown.credits).toBe(uhd.credits)
  })

  it("不传画质也回落到最贵档(同一个理由)", () => {
    const none = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10 })!
    const uhd = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "4k" })!
    expect(none.credits).toBe(uhd.credits)
  })

  it("MiniMax 的超额参考图要加钱(前 5 张免费,第 6 张起每张 $0.038)", () => {
    const five = quoteVideo(table, { modelId: "minimax-h3-ref", durationSec: 10, quality: "768p", refImages: 5 })!
    const nine = quoteVideo(table, { modelId: "minimax-h3-ref", durationSec: 10, quality: "768p", refImages: 9 })!
    expect(nine.costUsd - five.costUsd).toBeCloseTo(4 * 0.038, 6)
  })

  it("只有 MiniMax 这样收 —— 别的模型加参考图不加钱", () => {
    const a = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p", refImages: 1 })!
    const b = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p", refImages: 9 })!
    expect(b.costUsd).toBeCloseTo(a.costUsd, 6)
  })

  it("Seedance 2.5 只有 480p/720p 两档,和模型注册表对得上", () => {
    const t = table.models["seedance-2.5-ref"]
    expect(t.kind).toBe("video")
    expect(Object.keys((t as { usdPerSecond: Record<string, number> }).usdPerSecond).sort()).toEqual([
      "480p",
      "720p",
    ])
  })
})

describe("图片报价", () => {
  it("gpt-image-2 默认档一张 = 22 积分(¥0.216 向上取整)", () => {
    // $0.015 → ¥0.108 → ×2 倍率 = ¥0.216 → 21.6 → **进位** 22
    const q = quoteImage(table, { modelId: "gpt-image-2" })!
    expect(q.credits).toBe(22)
  })

  it("nano-banana-pro 默认档一张 = 182 积分(它比 gpt-image-2 贵一个量级)", () => {
    // $0.126 → ¥0.9072 → ×2 = ¥1.8144 → 182
    const q = quoteImage(table, { modelId: "nano-banana-pro" })!
    expect(q.credits).toBe(182)
    expect(q.credits).toBeGreaterThan(quoteImage(table, { modelId: "gpt-image-2" })!.credits)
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

  it("显式传了认不出的档位 → 回落最贵档(和视频同一个理由)", () => {
    const high = quoteImage(table, { modelId: "gpt-image-2", tier: "high" })!
    const weird = quoteImage(table, { modelId: "gpt-image-2", tier: "ultra" })!
    expect(weird.credits).toBe(high.credits)
  })
})

describe("文本按 token 计费", () => {
  it("一轮重度会话(50 万输入 + 5 万输出)gpt-5.6 = 3888 积分(¥38.88)", () => {
    // 0.5×$4.5 + 0.05×$27 = $3.60 → ×7.2 = ¥25.92 → ×1.5 倍率 = ¥38.88
    // 对照:一条 15 秒 720p Seedance 2.0 是 3224 积分 —— **聊天可以比出片还贵**,
    // 这就是把文本从「免费」改成「计费」的直接原因
    const q = quoteText(table, { modelId: "gpt-5.6", tokensIn: 500_000, tokensOut: 50_000 })!
    expect(q.credits).toBe(3888)
    expect(q.costUsd).toBeCloseTo(3.6, 4)
  })

  it("换便宜模型能省两个数量级 —— 这个差距要能在账单上看出来", () => {
    const usage = { tokensIn: 500_000, tokensOut: 50_000 }
    const pricey = quoteText(table, { modelId: "gpt-5.6", ...usage })!
    const cheap = quoteText(table, { modelId: "deepseek-v4-flash", ...usage })!
    expect(pricey.costUsd / cheap.costUsd).toBeGreaterThan(30)
  })

  it("输入输出分别计价(输出比输入贵)", () => {
    const inOnly = quoteText(table, { modelId: "gpt-5.6", tokensIn: 1_000_000, tokensOut: 0 })!
    const outOnly = quoteText(table, { modelId: "gpt-5.6", tokensIn: 0, tokensOut: 1_000_000 })!
    expect(outOnly.costUsd).toBeGreaterThan(inOnly.costUsd)
  })

  it("**缓存命中便宜一个数量级** —— 长对话里大部分输入是命中,不分档会系统性多收", () => {
    const usage = { tokensIn: 500_000, tokensOut: 50_000 }
    const allFresh = quoteText(table, { modelId: "gpt-5.6", ...usage })!
    // 40 万命中、10 万未命中(多轮对话的典型样子)
    const mostlyCached = quoteText(table, {
      modelId: "gpt-5.6",
      ...usage,
      cacheReadTokens: 400_000,
    })!
    // 0.1×4.5 + 0.4×0.45 + 0.05×27 = 0.45 + 0.18 + 1.35 = $1.98(全价是 $3.60)
    expect(mostlyCached.costUsd).toBeCloseTo(1.98, 4)
    expect(allFresh.costUsd / mostlyCached.costUsd).toBeGreaterThan(1.8)
  })

  it("写缓存比未命中更贵(gpt-5.6:$5.625 vs $4.50)", () => {
    const base = { modelId: "gpt-5.6", tokensIn: 100_000, tokensOut: 0 }
    const fresh = quoteText(table, base)!
    const written = quoteText(table, { ...base, cacheWriteTokens: 100_000 })!
    expect(written.costUsd).toBeGreaterThan(fresh.costUsd)
  })

  it("脏 usage(细分比总数还大)不能算出负成本", () => {
    const q = quoteText(table, {
      modelId: "gpt-5.6",
      tokensIn: 1_000,
      tokensOut: 0,
      cacheReadTokens: 999_999,
      cacheWriteTokens: 999_999,
    })!
    expect(q.costUsd).toBeGreaterThan(0)
    // 全部按命中价:1000 × $0.45/1M
    expect(q.costUsd).toBeCloseTo((1_000 / 1_000_000) * 0.45, 8)
  })

  it("不传细分 = 全按未命中价(保守方向,不凭空给折扣)", () => {
    const a = quoteText(table, { modelId: "gpt-5.6", tokensIn: 100_000, tokensOut: 0 })!
    const b = quoteText(table, {
      modelId: "gpt-5.6",
      tokensIn: 100_000,
      tokensOut: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })!
    expect(a.costUsd).toBeCloseTo(b.costUsd, 8)
  })

  it("再小的用量也至少收 1 分(向上取整的必然结果,不是 bug)", () => {
    const q = quoteText(table, { modelId: "deepseek-v4-flash", tokensIn: 1, tokensOut: 1 })!
    expect(q.credits).toBe(1)
  })

  it("负数 token 当 0(别让脏 usage 变成负账)", () => {
    const q = quoteText(table, { modelId: "gpt-5.6", tokensIn: -100, tokensOut: -100 })!
    expect(q.costUsd).toBe(0)
    expect(q.credits).toBe(0)
  })

  it("把 markup.text 调回 0 就是「文本免费」—— 旧行为这条路仍然通", () => {
    const t = applyOverrides(table, { "markup.text": 0 })
    const q = quoteText(t, { modelId: "gpt-5.6", tokensIn: 50_000_000, tokensOut: 10_000_000 })!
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
    expect(quoteImage(table, { modelId: "seedance-ref" })).toBeNull()
    expect(quoteVideo(table, { modelId: "gpt-image-2", durationSec: 10 })).toBeNull()
  })
})

describe("线上覆盖", () => {
  it("改某一档的单价立即反映到报价,**不影响其它档**", () => {
    const t = applyOverrides(table, { "model.seedance-ref.usdPerSecond.720p": 0.398 }) // 翻倍
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!
    const after = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!
    expect(after.costUsd).toBeCloseTo(before.costUsd * 2, 6)

    const sdBefore = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "480p" })!
    const sdAfter = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "480p" })!
    expect(sdAfter.credits).toBe(sdBefore.credits)
  })

  it("改图片档位价", () => {
    const t = applyOverrides(table, { "model.nano-banana-pro.usdPerImage.1K": 0.252 })
    const before = quoteImage(table, { modelId: "nano-banana-pro" })!
    const after = quoteImage(t, { modelId: "nano-banana-pro" })!
    expect(after.costUsd).toBeCloseTo(before.costUsd * 2, 6)
  })

  it("改汇率和倍率都生效", () => {
    const t = applyOverrides(table, { "fx.usdToCny": 14.4, "markup.video": 3 })
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!
    const after = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!
    expect(after.priceCny).toBeCloseTo(before.priceCny * 4, 6) // 汇率 ×2 × 倍率 ×2
  })

  it("原表不被改动(applyOverrides 是纯的)", () => {
    const before = quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!.credits
    applyOverrides(table, { "model.seedance-ref.usdPerSecond.720p": 999 })
    expect(
      quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!.credits,
    ).toBe(before)
  })

  it.each([
    ["负数", { "model.seedance-ref.usdPerSecond.720p": -1 }],
    ["NaN", { "model.seedance-ref.usdPerSecond.720p": Number.NaN }],
    ["认不出的键", { 随便写的: 5 }],
    ["没登记的模型", { "model.没这个.usdPerSecond.720p": 5 }],
    ["kind 上不存在的字段", { "model.seedance-ref.usdPerImage.720p": 99 }],
    ["模型没有的档位(不凭空加档)", { "model.seedance-2.5-ref.usdPerSecond.4k": 99 }],
  ])("脏覆盖(%s)被忽略,整张表不崩", (_label, bad) => {
    const t = applyOverrides(table, bad as Record<string, number>)
    const q = quoteVideo(t, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })
    expect(q).not.toBeNull()
    expect(q!.credits).toBe(
      quoteVideo(table, { modelId: "seedance-ref", durationSec: 10, quality: "720p" })!.credits,
    )
  })

  it("凭空加档真的没被加进去(否则 4K 会突然变成可选)", () => {
    const t = applyOverrides(table, { "model.seedance-2.5-ref.usdPerSecond.4k": 99 })
    const p = t.models["seedance-2.5-ref"] as { usdPerSecond: Record<string, number> }
    expect(Object.keys(p.usdPerSecond).sort()).toEqual(["480p", "720p"])
  })
})

describe("毛利", () => {
  it("每一档的售价都高于成本 —— 倍率配错成 <1 会亏,这条盯着", () => {
    for (const [modelId, qualities] of [
      ["seedance-ref", ["480p", "720p", "1080p", "4k"]],
      ["seedance-2.5-ref", ["480p", "720p"]],
      ["minimax-h3-ref", ["768p", "2k"]],
      ["kling-o3-ref", ["720p", "1080p", "4k"]],
    ] as const) {
      for (const quality of qualities) {
        const q = quoteVideo(table, { modelId, durationSec: 15, quality })!
        expect(q.priceCny).toBeGreaterThan(q.costUsd * table.usdToCny)
      }
    }
  })

  it("价目表的画质档要和模型注册表对得上 —— 漂了就会回落到最贵档,悄悄标高", () => {
    // 这条是价目表与模型注册表之间的**契约**。加画质档时两边都要改
    const expected: Record<string, string[]> = {
      "seedance-ref": ["1080p", "480p", "4k", "720p"],
      "seedance-2.5-ref": ["480p", "720p"],
      "minimax-h3-ref": ["2k", "768p"],
      "kling-o3-ref": ["1080p", "4k", "720p"],
    }
    for (const [modelId, qualities] of Object.entries(expected)) {
      const p = table.models[modelId] as { usdPerSecond: Record<string, number> }
      expect(Object.keys(p.usdPerSecond).sort()).toEqual(qualities)
    }
  })
})
