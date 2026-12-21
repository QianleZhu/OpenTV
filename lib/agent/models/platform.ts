import { createAssistantMessageEventStream, type AssistantMessage, type Model, type ToolCall } from "@earendil-works/pi-ai"
import type { AgentTool, StreamFn } from "@earendil-works/pi-agent-core"
import { jsonSchema, streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from "ai"

// 长任务压缩较早的工具结果，保留用户约束、计划和最近 10 条消息，不把旧正文摘要当成写入依据。
export function compactWorkingHistory(messages: ModelMessage[]): ModelMessage[] {
  const keepRecent = 10
  if (messages.length <= 20) return messages
  const cutoff = messages.length - keepRecent
  return messages.map((msg, idx) => {
    if (idx >= cutoff || msg.role !== "tool" || !Array.isArray(msg.content)) return msg
    return {
      ...msg,
      content: msg.content.map(part => {
        if (part.type !== "tool-result" || !part.output || part.output.type !== "text") return part
        const raw = part.output.value
        if (raw.length <= 600) return part
        return {
          ...part,
          output: {
            type: "text" as const,
            value: raw.slice(0, 360) + "\n…[已压缩较早工具输出，如需编辑请重新读取节点全文]",
          },
        }
      }),
    }
  })
}

// Pi 负责循环，平台模型负责单轮传输。使用已包装的模型保证每轮只结算一次。
export function platformStream(options: {
  model: LanguageModel; modelId: string; system: string; history: ModelMessage[]
  tools: AgentTool[]; search: ToolSet; temperature?: number
}) {
  const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const model: Model<"openai-completions"> = {
    id: options.modelId, name: options.modelId, provider: "evolink", api: "openai-completions",
    baseUrl: "", reasoning: true, input: ["text", "image"], contextWindow: 128000, maxTokens: 8192, cost,
  }
  const history = [...options.history]
  const tools: ToolSet = { ...options.search }
  for (const t of options.tools) {
    tools[t.name] = tool({ description: t.description, inputSchema: jsonSchema(t.parameters) })
  }
  let consumed = 0
  const streamFn: StreamFn = (_, context, settings) => {
    const events = createAssistantMessageEventStream()
    const message: AssistantMessage = {
      role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: "stop", usage: { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } },
    }
    // 历史保留供应商原生视觉与推理信息，只追加 Pi 产生的工具结果和插话。
    const incoming = context.messages.slice(consumed)
    let first = consumed === 0
    consumed = context.messages.length
    for (const m of incoming) {
      if (m.role === "toolResult") history.push({ role: "tool", content: [{
        type: "tool-result", toolCallId: m.toolCallId, toolName: m.toolName,
        output: { type: "text", value: m.content.map(c => c.type === "text" ? c.text : "").join("\n") },
      }] })
      if (m.role === "user") {
        if (!first) history.push({ role: "user", content: typeof m.content === "string" ? m.content
          : m.content.map(c => c.type === "text" ? c.text : "").join("\n") })
        first = false
      }
    }
    // 一个模型调用只生成一个步骤，调用权和取消信号留在 Pi。
    async function read() {
      events.push({ type: "start", partial: message })
      const result = streamText({ model: options.model, messages: compactWorkingHistory(history), system: options.system,
        tools, temperature: options.temperature, abortSignal: settings?.signal, maxRetries: 0 })
      for await (const part of result.fullStream) {
        if (part.type === "error") throw part.error
        if (part.type === "abort") throw new Error("已停止")
        if (part.type === "reasoning-start") {
          message.content.push({ type: "thinking", thinking: "" })
          events.push({ type: "thinking_start", contentIndex: message.content.length - 1, partial: message })
        }
        if (part.type === "reasoning-delta") {
          let last = message.content.at(-1)
          if (last?.type !== "thinking") {
            last = { type: "thinking", thinking: "" }
            message.content.push(last)
            events.push({ type: "thinking_start", contentIndex: message.content.length - 1, partial: message })
          }
          last.thinking += part.text
          events.push({ type: "thinking_delta", contentIndex: message.content.length - 1, delta: part.text, partial: message })
        }
        if (part.type === "reasoning-end") {
          const last = message.content.at(-1)
          if (last?.type === "thinking") {
            events.push({ type: "thinking_end", contentIndex: message.content.length - 1, content: last.thinking, partial: message })
          }
        }
        if (part.type === "text-start") message.content.push({ type: "text", text: "" })
        if (part.type === "text-delta") {
          const text = message.content.at(-1)
          if (text?.type === "text") text.text += part.text
          events.push({ type: "text_delta", contentIndex: message.content.length - 1, delta: part.text, partial: message })
        }
        if (part.type === "tool-call" && !part.providerExecuted) {
          const call: ToolCall = { type: "toolCall", name: part.toolName, id: part.toolCallId,
            arguments: part.input as ToolCall["arguments"] }
          message.content.push(call)
          message.stopReason = "toolUse"
          events.push({ type: "toolcall_end", contentIndex: message.content.length - 1, toolCall: call, partial: message })
        }
      }
      const usage = await result.usage
      message.usage.input = usage.inputTokens ?? 0
      message.usage.output = usage.outputTokens ?? 0
      message.usage.totalTokens = usage.totalTokens ?? message.usage.input + message.usage.output
      history.push(...(await result.response).messages)
      events.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message })
    }
    void read().catch(error => {
      const reason = settings?.signal?.aborted ? "aborted" : "error"
      message.stopReason = reason
      message.errorMessage = error instanceof Error ? error.message : "模型请求失败"
      events.push({ type: "error", reason, error: message })
    })
    return events
  }
  return { model, streamFn }
}
