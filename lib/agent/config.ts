// 规划 Agent 的每项目配置(纯数据/校验,客户端可安全引入——不碰 prisma)。
// 服务端读写在 config-store.ts;弹窗 UI 与聊天页从这里取类型/工具目录/默认值。

/// 可配置的工具名(与 buildAgentTools 的键一一对应)
export type AgentToolName =
  | "plan_todos"
  | "upsert_content"
  | "read_content"
  | "instantiate_workflow_preset"
  | "build_workflow"
  | "read_workflow"
  | "update_workflow"
  | "run_workflow"
  | "read_run_results"

/// 工具目录:配置弹窗勾选用(名 + 展示名 + 一句说明)
export const AGENT_TOOL_CATALOG: { name: AgentToolName; label: string; desc: string }[] = [
  { name: "plan_todos", label: "任务清单", desc: "列计划、逐项推进" },
  { name: "upsert_content", label: "写入/更新内容库", desc: "新建或更新内容对象(有 id 则更新)" },
  { name: "read_content", label: "读取内容", desc: "读回内容对象再改" },
  { name: "instantiate_workflow_preset", label: "实例化工作流预设", desc: "从 Skill 预设建图" },
  { name: "build_workflow", label: "自由搭建工作流", desc: "按节点目录组装图" },
  { name: "read_workflow", label: "读取工作流", desc: "读回图的节点/连线/配置" },
  { name: "update_workflow", label: "更新工作流", desc: "原地改图(边看边改)" },
  { name: "run_workflow", label: "触发运行", desc: "运行工作流(消耗真实费用)" },
  { name: "read_run_results", label: "读取运行结果", desc: "查看运行状态与产物" },
]

export const ALL_AGENT_TOOL_NAMES: AgentToolName[] = AGENT_TOOL_CATALOG.map((t) => t.name)

export type AgentConfigData = {
  /// 规范模型 ID;null = 用注册表默认
  model: string | null
  thinking: boolean
  temperature: number
  maxTurns: number
  instructions: string
  /// 启用的工具名(全选即数组含全部)
  tools: AgentToolName[]
  /// 为本 Agent 勾选启用的技巧库(PromptSkill)id;Agent 只读这些的元数据 + 按需取全文
  enabledSkillIds: string[]
}

export const TEMPERATURE_RANGE = { min: 0, max: 2, step: 0.1 } as const
export const MAX_TURNS_RANGE = { min: 1, max: 32 } as const
export const INSTRUCTIONS_MAXLEN = 4000

export const DEFAULT_AGENT_CONFIG: AgentConfigData = {
  model: null,
  thinking: true,
  temperature: 1,
  maxTurns: 16,
  instructions: "",
  tools: ALL_AGENT_TOOL_NAMES,
  enabledSkillIds: [],
}

function clamp(n: number, lo: number, hi: number): number {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo
}

/// 把 DB 行 / 部分补丁规整成完整合法配置(夹取范围、过滤未知工具名)。
/// tools 缺省(非数组)视为全部启用;空数组表示一个都不开(合法)。
export function normalizeAgentConfig(input: Partial<AgentConfigData> | null | undefined): AgentConfigData {
  const c = { ...DEFAULT_AGENT_CONFIG, ...(input ?? {}) }
  const allow = new Set<string>(ALL_AGENT_TOOL_NAMES)
  return {
    model: typeof c.model === "string" && c.model ? c.model : null,
    thinking: c.thinking !== false,
    temperature: clamp(Number(c.temperature), TEMPERATURE_RANGE.min, TEMPERATURE_RANGE.max),
    maxTurns: Math.round(clamp(Number(c.maxTurns), MAX_TURNS_RANGE.min, MAX_TURNS_RANGE.max)),
    instructions: typeof c.instructions === "string" ? c.instructions.slice(0, INSTRUCTIONS_MAXLEN) : "",
    tools: Array.isArray(c.tools)
      ? ([
          ...new Set(
            // 旧配置里的 create_content/update_content 已合并为 upsert_content
            c.tools.map((t) => {
              const s = t as string
              return s === "create_content" || s === "update_content" ? "upsert_content" : s
            }),
          ),
        ].filter((t) => allow.has(t)) as AgentToolName[])
      : ALL_AGENT_TOOL_NAMES,
    enabledSkillIds: Array.isArray(c.enabledSkillIds)
      ? c.enabledSkillIds.filter((id): id is string => typeof id === "string")
      : [],
  }
}
