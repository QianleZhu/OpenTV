// Agent 节点可挂载的工具「实现」注册表(Vercel AI SDK tool 规范 + zod 入参)。
// 引入了 ai/zod,较重——只应被 execute 惰性引入,不进客户端包。
// 挂载列表的「选项数据」在 agent-tool-options.ts(轻量、可静态引用);新增工具两边对齐 value。

import { tool, type Tool, type ToolSet } from "ai"
import { z } from "zod"

export { AGENT_TOOL_OPTIONS } from "./agent-tool-options"

const MAX_TOOL_RESULT_CHARS = 4000

export const AGENT_TOOLS: Record<string, Tool> = {
  http_request: tool({
    description:
      "调用外部 HTTP 接口获取数据。适合查询实时信息、调用第三方服务。返回响应状态与正文。",
    inputSchema: z.object({
      url: z.string().url().describe("完整的接口地址(https://…)"),
      method: z.enum(["GET", "POST"]).default("GET").describe("请求方法"),
    }),
    async execute({ url, method }) {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 15_000)
      try {
        const response = await fetch(url, { method, signal: controller.signal })
        const text = await response.text()
        return {
          status: response.status,
          // 防止超长响应挤爆上下文
          body: text.slice(0, MAX_TOOL_RESULT_CHARS),
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return { status: 0, body: "请求超时(15s)" }
        }
        return {
          status: 0,
          body: `请求失败:${error instanceof Error ? error.message : String(error)}`,
        }
      } finally {
        clearTimeout(timeout)
      }
    },
  }),

  current_time: tool({
    description: "获取当前日期与时间(ISO 格式),用于需要时效性的内容。",
    inputSchema: z.object({}),
    async execute() {
      const now = new Date()
      return { iso: now.toISOString(), local: now.toLocaleString("zh-CN") }
    },
  }),
}

/// 按配置里勾选的名字挑出工具集;未知名字(如注册表后来删了的)静默忽略
export function pickAgentTools(names: unknown): ToolSet {
  if (!Array.isArray(names)) return {}
  const picked: ToolSet = {}
  for (const name of names) {
    if (typeof name === "string" && AGENT_TOOLS[name]) {
      picked[name] = AGENT_TOOLS[name]
    }
  }
  return picked
}
