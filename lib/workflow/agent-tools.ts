// Agent 节点可挂载的工具注册表(Vercel AI SDK tool 规范 + zod 入参)。
// 新工具:在 AGENT_TOOLS 加一个 tool(),AGENT_TOOL_OPTIONS 自动出现在节点配置的挂载列表里。
// 知识库检索工具在知识库真实化后加入;MCP 工具经 AI SDK 的 MCP 客户端接入(后续)。

import { tool, type Tool, type ToolSet } from "ai"
import { z } from "zod"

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

/// 节点配置 multiselect 的选项(注册表的投影)
export const AGENT_TOOL_OPTIONS = [
  { value: "http_request", label: "HTTP 请求" },
  { value: "current_time", label: "当前时间" },
]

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
