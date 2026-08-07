// Responses 口(/v1/responses)的两条硬约束,都是实战里踩出来的:
//
//  ① input 里每个 item 的 **id 必须唯一**。落库回放的推理 part 带着供应商侧的 rs_… id,
//     同一个 id 出现两次就 400:「Duplicate item found with id rs_…」。
//  ② 供应商的 4xx 是**确定性**失败,重试同一份 payload 必然再失败 —— 白等三轮,
//     还会把「请求不合法」误报成「连不上模型服务」。
//
// 这两段判断的逻辑和 app/api/projects/[projectId]/chat/route.ts 里同形。

import { describe, expect, it } from "vitest"

type Part = { type: string; text?: string }
type Msg = { role: string; parts: Part[] }

function stripReasoningParts(m: Msg): Msg {
  if (!m.parts.some((p) => p.type === "reasoning")) return m
  return { ...m, parts: m.parts.filter((p) => p.type !== "reasoning") }
}

function isDeterministicFailure(e: unknown): boolean {
  if (!e || typeof e !== "object") return false
  const err = e as { statusCode?: number; isRetryable?: boolean }
  if (err.isRetryable === false && typeof err.statusCode === "number") {
    return err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429
  }
  return false
}

describe("走 Responses 时剥掉历史推理块", () => {
  it("推理 part 被去掉,正文和工具轨迹留着", () => {
    const out = stripReasoningParts({
      role: "assistant",
      parts: [
        { type: "reasoning", text: "让我想想" },
        { type: "text", text: "结论" },
        { type: "tool-update_node" },
      ],
    })
    expect(out.parts.map((p) => p.type)).toEqual(["text", "tool-update_node"])
  })

  it("没有推理 part 时原样返回(不白复制一份对象)", () => {
    const m = { role: "user", parts: [{ type: "text", text: "你好" }] }
    expect(stripReasoningParts(m)).toBe(m)
  })

  it("一条消息里多个推理 part 全部剥掉 —— 它们往往共用同一个 rs_ id,正是 400 的来源", () => {
    const out = stripReasoningParts({
      role: "assistant",
      parts: [
        { type: "reasoning", text: "第一段" },
        { type: "reasoning", text: "第二段" },
        { type: "text", text: "答案" },
      ],
    })
    expect(out.parts).toHaveLength(1)
  })

  it("剥完之后整段历史里不该再有推理 part", () => {
    const history: Msg[] = [
      { role: "user", parts: [{ type: "text", text: "问" }] },
      { role: "assistant", parts: [{ type: "reasoning", text: "想" }, { type: "text", text: "答" }] },
      { role: "user", parts: [{ type: "text", text: "再问" }] },
      { role: "assistant", parts: [{ type: "reasoning", text: "又想" }] },
    ]
    const stripped = history.map(stripReasoningParts)
    expect(stripped.flatMap((m) => m.parts).some((p) => p.type === "reasoning")).toBe(false)
    // 用户消息一条不少
    expect(stripped.filter((m) => m.role === "user")).toHaveLength(2)
  })
})

describe("哪些失败不该重试", () => {
  it("400(请求不合法,如 item id 重复)→ 不重试", () => {
    expect(isDeterministicFailure({ statusCode: 400, isRetryable: false })).toBe(true)
  })

  it("429 限流 → **要**重试(等一下确实可能过)", () => {
    expect(isDeterministicFailure({ statusCode: 429, isRetryable: false })).toBe(false)
  })

  it("5xx / 连接级错误 → 要重试", () => {
    expect(isDeterministicFailure({ statusCode: 500, isRetryable: false })).toBe(false)
    expect(isDeterministicFailure({ statusCode: 503, isRetryable: true })).toBe(false)
    expect(isDeterministicFailure(new Error("socket hang up"))).toBe(false)
  })

  it("SDK 说可重试时就重试,别自作聪明", () => {
    expect(isDeterministicFailure({ statusCode: 400, isRetryable: true })).toBe(false)
  })

  it("形状不对的东西一律当可重试(宁可多试一次,不要把真故障吞成不可重试)", () => {
    expect(isDeterministicFailure(null)).toBe(false)
    expect(isDeterministicFailure("boom")).toBe(false)
    expect(isDeterministicFailure({})).toBe(false)
  })
})
