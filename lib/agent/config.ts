// 规划 Agent 的每项目配置(纯数据/校验,客户端可安全引入——不碰 prisma)。
// 服务端读写在 config-store.ts;弹窗 UI 与聊天页从这里取类型/工具目录/默认值。

/// 可配置的工具名(与 buildAgentTools 的键一一对应)。
/// 画布形态下 Agent = 创作对话顾问 + 被引用节点的编辑器;不搭工作流 / 不建节点 / 不生成媒体。
/// read_skill 是「恒开」的基础设施(渐进披露的机制本身,关掉等于让它凭记忆臆造手艺),故不在此列。
export type AgentToolName = "plan_todos" | "self_check" | "update_node" | "web_search"

/// 工具目录:配置弹窗勾选用(名 + 展示名 + 一句说明)
export const AGENT_TOOL_CATALOG: { name: AgentToolName; label: string; desc: string }[] = [
  { name: "plan_todos", label: "任务清单", desc: "列计划、逐项推进" },
  { name: "self_check", label: "交付前自检", desc: "按阶段拉检查清单,逐条核对再交付" },
  // 唯一的**写**操作,所以给开关:「只给我建议,别动我的节点」是个合理偏好
  { name: "update_node", label: "改写引用的节点", desc: "直接改你点中的节点(提示词/画幅/时长…)" },
  // 供应商服务端执行,不是我们实现的 tool —— 所以它不进 buildAgentTools,
  // 由聊天路由按「开关 + 模型是否支持」决定要不要下发(见 getAgentWebSearchTools)
  { name: "web_search", label: "联网搜索", desc: "查资料并带回链接;只有部分模型支持" },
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
  /// **保存那一刻工具目录里有哪些**。用来区分「用户主动关掉了」和「那时候还没这个工具」——
  /// tools 存的是已启用项,不记这个的话,以后每加一个新工具,老配置都会把它当成「关闭」,
  /// 表现成功能凭空消失(self_check 上线时就这样了一次)。
  toolsSeen: AgentToolName[]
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
  toolsSeen: ALL_AGENT_TOOL_NAMES,
}

function clamp(n: number, lo: number, hi: number): number {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo
}

const knownTools = (v: unknown): AgentToolName[] => {
  const allow = new Set<string>(ALL_AGENT_TOOL_NAMES)
  return Array.isArray(v)
    ? ([...new Set(v.filter((t): t is string => typeof t === "string").filter((t) => allow.has(t)))] as AgentToolName[])
    : []
}

/// 把 DB 行 / 部分补丁规整成完整合法配置(夹取范围、过滤未知工具名)。
/// tools 缺省(非数组)视为全部启用;空数组表示一个都不开(合法)。
///
/// **新增的工具默认开**:拿 toolsSeen 和当前目录求差,差集里的工具是「保存之后才有的」,
/// 用户没机会对它表态,所以按默认(开)算。老行没有 toolsSeen 时退化成
/// 「把当时启用的当作当时见过的」—— 那种情况下如果用户曾经手动关掉过某个工具,
/// 这次会被重新打开。宁可这样,也不要让新功能凭空消失。
export function normalizeAgentConfig(input: Partial<AgentConfigData> | null | undefined): AgentConfigData {
  const c = { ...DEFAULT_AGENT_CONFIG, ...(input ?? {}) }

  let tools: AgentToolName[]
  if (!Array.isArray(c.tools)) {
    tools = ALL_AGENT_TOOL_NAMES
  } else {
    const enabled = knownTools(c.tools)
    // **看原始入参而不是合并后的 c**:DEFAULT_AGENT_CONFIG 里 toolsSeen 是全量,
    // 一 spread 就把「这行没有 toolsSeen」伪装成「见过全部工具」,新工具又会被当成关掉
    const rawSeen = input?.toolsSeen
    const seen = new Set<string>(Array.isArray(rawSeen) ? knownTools(rawSeen) : enabled)
    const fresh = ALL_AGENT_TOOL_NAMES.filter((t) => !seen.has(t))
    tools = [...new Set([...enabled, ...fresh])]
  }

  return {
    model: typeof c.model === "string" && c.model ? c.model : null,
    thinking: c.thinking !== false,
    temperature: clamp(Number(c.temperature), TEMPERATURE_RANGE.min, TEMPERATURE_RANGE.max),
    maxTurns: Math.round(clamp(Number(c.maxTurns), MAX_TURNS_RANGE.min, MAX_TURNS_RANGE.max)),
    instructions: typeof c.instructions === "string" ? c.instructions.slice(0, INSTRUCTIONS_MAXLEN) : "",
    tools,
    // 由服务端盖章:它知道自己这版目录有哪些,不信客户端报上来的
    toolsSeen: ALL_AGENT_TOOL_NAMES,
  }
}
