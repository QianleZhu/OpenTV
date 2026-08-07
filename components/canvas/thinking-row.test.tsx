// @vitest-environment jsdom
//
// 不变量:等回复时**只能有一个助手头像**。
//
// 踩过的坑:助手消息一建出来(还没有正文)MessageRow 就渲染了它的头像,
// 而外面又渲染了一个「在想」提示块 —— 屏幕上冒出两个头像。
// 所以两个条件必须互斥:外面那行只在「助手消息还没建出来」时出现。

import { describe, expect, it } from "vitest"
import type { UIMessage } from "ai"

/// 和面板/行组件里那两个判断同形
const awaitingFirstRow = (msgs: UIMessage[], busy: boolean) =>
  busy && msgs[msgs.length - 1]?.role !== "assistant"

const rowShowsThinking = (m: UIMessage, isLastAssistant: boolean, busy: boolean) =>
  isLastAssistant &&
  busy &&
  !m.parts.some((p) => {
    if (p.type === "text" || p.type === "reasoning") return !!(p as { text?: string }).text?.trim()
    return p.type.startsWith("tool-") || p.type === "dynamic-tool"
  })

const user = (text: string): UIMessage =>
  ({ id: "u", role: "user", parts: [{ type: "text", text }] }) as UIMessage
const assistant = (parts: UIMessage["parts"]): UIMessage =>
  ({ id: "a", role: "assistant", parts }) as UIMessage

/// 屏幕上会出现几个「在想」(= 几个多余头像的来源)
function thinkingCount(msgs: UIMessage[], busy: boolean): number {
  let n = awaitingFirstRow(msgs, busy) ? 1 : 0
  const last = msgs[msgs.length - 1]
  if (last?.role === "assistant" && rowShowsThinking(last, true, busy)) n += 1
  return n
}

describe("等回复时只能有一个「在想」", () => {
  it("刚发出、助手消息还没建出来 → 外面补一行", () => {
    expect(thinkingCount([user("你好")], true)).toBe(1)
  })

  it("助手消息建出来但还空着 → 只在那一行里显示(不是两个)", () => {
    // 这正是出两个头像的场景
    expect(thinkingCount([user("你好"), assistant([])], true)).toBe(1)
  })

  it("只有一个空的 text part 也算「还空着」", () => {
    expect(thinkingCount([user("你好"), assistant([{ type: "text", text: "" }])], true)).toBe(1)
  })

  it("正文来了 → 一个都不显示", () => {
    expect(thinkingCount([user("你好"), assistant([{ type: "text", text: "在" }])], true)).toBe(0)
  })

  it("先出推理块(还没正文)也算有东西看了,不再显示「在想」", () => {
    expect(
      thinkingCount([user("你好"), assistant([{ type: "reasoning", text: "让我想想" }])], true),
    ).toBe(0)
  })

  it("先调工具(没有正文)也算有东西看", () => {
    expect(
      thinkingCount([user("改一下"), assistant([{ type: "tool-update_node" }] as never)], true),
    ).toBe(0)
  })

  it("不忙时任何情况都不显示", () => {
    expect(thinkingCount([user("你好")], false)).toBe(0)
    expect(thinkingCount([user("你好"), assistant([])], false)).toBe(0)
  })
})
