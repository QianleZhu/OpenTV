// 创作 Agent 的工具层(它的"手")。画布形态下 Agent = 创作对话顾问:不搭工作流 / 不建节点 /
// 不写内容库 / 不生成媒体。手艺标准统一走「技巧库 + / 引用全文」(渐进披露 read_skill* 已移除)。
// 现仅保留 plan_todos(通用任务清单,可在配置里开关)。
// 失败一律返回 {ok:false,...} 而非抛错:错误喂回模型,让循环自愈重试。

import { tool, type ToolSet } from "ai"
import { z } from "zod"

export type AgentToolDeps = {
  /// 启用的工具名;缺省(undefined)= 全部启用。由 Agent 配置(可用工具开关)决定
  enabledTools?: readonly string[]
}

export function buildAgentTools(deps: AgentToolDeps): ToolSet {
  const { enabledTools } = deps

  const all: ToolSet = {
    plan_todos: tool({
      description:
        "列出/更新你的任务清单(计划先行,逐项推进)。每次全量传当前清单;同一时刻至多一项 in_progress。",
      inputSchema: z.object({
        todos: z
          .array(
            z.object({
              content: z.string().min(1).max(120),
              status: z.enum(["pending", "in_progress", "completed"]),
            }),
          )
          .min(1)
          .max(12),
      }),
      execute: async ({ todos }) => ({ ok: true, todos }),
    }),
  }

  // 未指定则全开;指定则只保留启用的工具(Agent 配置的「可用工具开关」)
  if (!enabledTools) return all
  const allow = new Set(enabledTools)
  return Object.fromEntries(Object.entries(all).filter(([name]) => allow.has(name)))
}
