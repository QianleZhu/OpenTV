// usage 解析的回归测试。
//
// 为什么专门给它写测试:第一版按「数字」读 inputTokens,而 AI SDK 的它是**嵌套对象**,
// 于是恒为 0,再被「取不到就不收」静默吞掉 —— 聊天一直免费,日志里一个字都没有。
// 这条测试钉住的是**SDK 真实的那个形状**,升级 SDK 时它会先红。

import { describe, expect, it } from "vitest"
import { readUsage } from "./billed-model"

/// AI SDK v7(provider spec v3)真实形状,照抄类型定义
const v3 = {
  inputTokens: { total: 12_000, noCache: 2_000, cacheRead: 9_500, cacheWrite: 500 },
  outputTokens: { total: 800, text: 700, reasoning: 100 },
}

describe("readUsage", () => {
  it("**嵌套对象形状**(SDK v7 真实形状)—— 第一版就是在这里错的", () => {
    expect(readUsage(v3)).toEqual({
      tokensIn: 12_000,
      tokensOut: 800,
      cacheReadTokens: 9_500,
      cacheWriteTokens: 500,
    })
  })

  it("扁平数字形状也认(旧版本 / 别的供应商可能是这样)", () => {
    expect(readUsage({ inputTokens: 300, outputTokens: 40 })).toEqual({
      tokensIn: 300,
      tokensOut: 40,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })
  })

  it("旧字段名(promptTokens / completionTokens)也认", () => {
    expect(readUsage({ promptTokens: 10, completionTokens: 5 })).toMatchObject({
      tokensIn: 10,
      tokensOut: 5,
    })
  })

  it("顶层 cachedInputTokens 也认(部分供应商这么给)", () => {
    expect(readUsage({ inputTokens: 100, outputTokens: 10, cachedInputTokens: 80 })).toMatchObject({
      cacheReadTokens: 80,
    })
  })

  it("只有输出没有输入也算数(不该因为一半缺失就整轮不收)", () => {
    expect(readUsage({ outputTokens: { total: 50 } })).toMatchObject({ tokensIn: 0, tokensOut: 50 })
  })

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["空对象", {}],
    ["形状不认识", { foo: 1 }],
    ["值是字符串", { inputTokens: "300", outputTokens: "40" }],
    ["值为负", { inputTokens: -1, outputTokens: -1 }],
  ])("读不出来时返回 null(%s)—— 调用方据此**报错**而不是静默免费", (_label, usage) => {
    expect(readUsage(usage)).toBeNull()
  })

  it("细分缺失时只回 0,不影响总数 —— quoteText 会把它们全按未命中全价算", () => {
    const r = readUsage({ inputTokens: { total: 500 }, outputTokens: { total: 20 } })
    expect(r).toEqual({ tokensIn: 500, tokensOut: 20, cacheReadTokens: 0, cacheWriteTokens: 0 })
  })
})
