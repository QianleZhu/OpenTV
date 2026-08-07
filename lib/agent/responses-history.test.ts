// Responses 口(/v1/responses)的两条硬约束,都是实战里踩出来的:
//
//  ① input 里每个 item 的 **id 必须唯一**。多步工具循环会把同一个输出项存进好几条
//     assistant 消息(每步各落一条),回放时同一个 id 出现多次就 400。
//     踩过两种 id:推理项 rs_…、正文项 msg_… —— 都在 part 的 providerMetadata.openai.itemId 里。
//  ② 供应商的 4xx 是**确定性**失败,重试同一份 payload 必然再失败 —— 白等三轮,
//     还会把「请求不合法」误报成「连不上模型服务」。
//
// 这两段判断的逻辑和 app/api/projects/[projectId]/chat/route.ts 里同形。

import { describe, expect, it } from "vitest"

type Part = { type: string; text?: string; providerMetadata?: unknown }
type Msg = { role: string; parts: Part[] }

function stripProviderItemIds(m: Msg): Msg {
  return {
    ...m,
    parts: m.parts
      .filter((p) => p.type !== "reasoning")
      .map((p) => {
        if (!p.providerMetadata) return p
        const copy: Part = { ...p }
        delete copy.providerMetadata
        return copy
      }),
  }
}

/// 整段历史里还剩几个供应商 item id(> 0 就有 400 的风险)
const remainingIds = (msgs: Msg[]) =>
  JSON.stringify(msgs.map(stripProviderItemIds)).match(/rs_|msg_/g)?.length ?? 0

function isDeterministicFailure(e: unknown): boolean {
  if (!e || typeof e !== "object") return false
  const err = e as { statusCode?: number; isRetryable?: boolean }
  if (err.isRetryable === false && typeof err.statusCode === "number") {
    return err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429
  }
  return false
}

describe("走 Responses 时剥掉历史里的供应商 item id", () => {
  it("推理 part 被去掉,正文和工具轨迹留着", () => {
    const out = stripProviderItemIds({
      role: "assistant",
      parts: [
        { type: "reasoning", text: "让我想想" },
        { type: "text", text: "结论" },
        { type: "tool-update_node" },
      ],
    })
    expect(out.parts.map((p) => p.type)).toEqual(["text", "tool-update_node"])
  })

  it("正文 part 的 providerMetadata 被摘掉 —— msg_… id 就在里面", () => {
    const out = stripProviderItemIds({
      role: "assistant",
      parts: [
        {
          type: "text",
          text: "结论",
          providerMetadata: { openai: { itemId: "msg_086d26abc", phase: "commentary" } },
        },
      ],
    })
    expect(out.parts[0]).toEqual({ type: "text", text: "结论" })
    expect(JSON.stringify(out)).not.toContain("msg_")
  })

  it("一条消息里多个推理 part 全部剥掉", () => {
    const out = stripProviderItemIds({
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
    const stripped = history.map(stripProviderItemIds)
    expect(stripped.flatMap((m) => m.parts).some((p) => p.type === "reasoning")).toBe(false)
    // 用户消息一条不少
    expect(stripped.filter((m) => m.role === "user")).toHaveLength(2)
  })

  it("**真实场景**:同一个 id 被多步循环存进 3 条消息,剥完一个 id 都不剩", () => {
    // 这就是线上那两次 400 的形状:每步各落一条 assistant 消息,带同一个 itemId
    const dup = (itemId: string, type = "text"): Part => ({
      type,
      text: "同一步的输出",
      providerMetadata: { openai: { itemId } },
    })
    const history: Msg[] = [
      { role: "user", parts: [{ type: "text", text: "问" }] },
      { role: "assistant", parts: [dup("msg_086d26aaa")] },
      { role: "assistant", parts: [dup("msg_086d26aaa"), dup("rs_086d26bbb", "reasoning")] },
      { role: "assistant", parts: [dup("msg_086d26aaa"), { type: "text", text: "答" }] },
    ]
    expect(JSON.stringify(history).match(/msg_086d26aaa/g)).toHaveLength(3) // 确认前提
    expect(remainingIds(history)).toBe(0)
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
