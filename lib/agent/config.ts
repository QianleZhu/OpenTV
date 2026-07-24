// 规划 Agent 的每项目配置(纯数据/校验,客户端可安全引入——不碰 prisma)。
// 服务端读写在 config-store.ts;弹窗 UI 与聊天页从这里取类型/工具目录/默认值。

/// 可配置的工具名(与 buildAgentTools 的键一一对应)。
/// 画布形态下 Agent = 创作对话顾问,不搭工作流 / 不建节点 / 不写内容库——那批旧工具已删。
/// read_skill / read_skill_resource 是「恒开」的基础设施(不进配置开关),故不在此列。
export type AgentToolName = "plan_todos"

/// 工具目录:配置弹窗勾选用(名 + 展示名 + 一句说明)
export const AGENT_TOOL_CATALOG: { name: AgentToolName; label: string; desc: string }[] = [
  { name: "plan_todos", label: "任务清单", desc: "列计划、逐项推进" },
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
      ? ([...new Set(c.tools as string[])].filter((t) => allow.has(t)) as AgentToolName[])
      : ALL_AGENT_TOOL_NAMES,
    enabledSkillIds: Array.isArray(c.enabledSkillIds)
      ? c.enabledSkillIds.filter((id): id is string => typeof id === "string")
      : [],
  }
}
