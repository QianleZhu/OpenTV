// 节点目录：Agent 与执行引擎之间的共享类型契约。
// 节点类型是平台预定义的固定库，放在代码里（不入库）：版本随代码受控，
// 加节点无需数据库迁移，Agent 直接读序列化后的目录。
// 详见 docs/specs/2026-06-29-content-engine-design.md §3。

export const PORT_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "structured",
] as const

/// 端口类型：在工作流图的边上流动的数据类型
export type PortType = (typeof PORT_TYPES)[number]

export function isPortType(value: unknown): value is PortType {
  return (
    typeof value === "string" &&
    (PORT_TYPES as readonly string[]).includes(value)
  )
}

/// 连接规则：上游输出类型必须等于下游输入类型（严格相等）
export function canConnect(outputType: PortType, inputType: PortType): boolean {
  return outputType === inputType
}

/// 端口声明：节点「吃什么、吐什么」的最小单元
export type PortSpec = {
  name: string
  type: PortType
  /// 端口类型可由该名称的 config 字段动态覆盖（如资产输入节点按 kind 决定输出类型）
  typeFromConfig?: string
}

/// 节点可配置项的声明（供画布表单与 Agent 填参时校验）
export type ConfigField = {
  name: string
  kind: "string" | "number" | "boolean" | "assetRef"
  required?: boolean
}

/// 三大类节点：结构（图的起点/终点）、功能（固定库）、扩展（逃生口）
export type NodeCategory = "structural" | "functional" | "extension"

/// 节点类型定义：目录里的一个「零件规格」
export type NodeTypeDef = {
  type: string
  category: NodeCategory
  label: string
  inputs: PortSpec[]
  outputs: PortSpec[]
  configFields?: ConfigField[]
}

export const NODE_CATALOG: NodeTypeDef[] = [
  // ── 结构节点：图的起点与终点 ──
  {
    type: "inspiration_input",
    category: "structural",
    label: "灵感入口",
    inputs: [],
    outputs: [{ name: "spec", type: "structured" }],
  },
  {
    type: "asset_input",
    category: "structural",
    label: "资产输入",
    inputs: [],
    // 输出类型由 kind 配置（image/audio/video）动态决定；image 为默认兜底
    outputs: [{ name: "asset", type: "image", typeFromConfig: "kind" }],
    configFields: [
      { name: "assetId", kind: "assetRef", required: true },
      { name: "kind", kind: "string", required: true },
    ],
  },
  {
    type: "publish",
    category: "structural",
    label: "发布",
    inputs: [{ name: "video", type: "video" }],
    outputs: [],
  },

  // ── 功能节点（固定库）：稳定、可观测的标准能力 ──
  {
    type: "script",
    category: "functional",
    label: "文案",
    inputs: [{ name: "spec", type: "structured" }],
    outputs: [{ name: "text", type: "text" }],
  },
  {
    type: "generate_image",
    category: "functional",
    label: "生图",
    inputs: [{ name: "prompt", type: "text" }],
    outputs: [{ name: "image", type: "image" }],
  },
  {
    type: "generate_video",
    category: "functional",
    label: "生视频",
    inputs: [{ name: "image", type: "image" }],
    outputs: [{ name: "video", type: "video" }],
  },
  {
    type: "tts",
    category: "functional",
    label: "配音",
    inputs: [{ name: "text", type: "text" }],
    outputs: [{ name: "audio", type: "audio" }],
  },
  {
    type: "filter",
    category: "functional",
    label: "滤镜",
    inputs: [{ name: "image", type: "image" }],
    outputs: [{ name: "image", type: "image" }],
  },
  {
    type: "compose",
    category: "functional",
    label: "剪辑合成",
    inputs: [
      { name: "image", type: "image" },
      { name: "audio", type: "audio" },
      { name: "video", type: "video" },
    ],
    outputs: [{ name: "video", type: "video" }],
  },

  // ── 扩展节点（逃生口）：在固定库之上保留无限扩展性 ──
  {
    type: "interface",
    category: "extension",
    label: "Interface",
    inputs: [],
    outputs: [{ name: "data", type: "structured" }],
    configFields: [
      { name: "url", kind: "string", required: true },
      { name: "method", kind: "string" },
    ],
  },
  {
    type: "agent",
    category: "extension",
    label: "Agent",
    inputs: [{ name: "input", type: "structured" }],
    outputs: [{ name: "output", type: "structured" }],
    configFields: [
      { name: "prompt", kind: "string", required: true },
      { name: "temperature", kind: "number" },
    ],
  },
]

// 注册表索引：按 type 常数时间查找
const catalogByType = new Map(NODE_CATALOG.map((node) => [node.type, node]))

export function getNodeType(type: string): NodeTypeDef | undefined {
  return catalogByType.get(type)
}

/// 序列化目录供 Agent 读取（NODE_CATALOG 已是 JSON 安全结构）
export function serializeCatalog(): NodeTypeDef[] {
  return NODE_CATALOG
}

/// 解析端口的有效类型：若声明了 typeFromConfig 且 config 给出合法 PortType 则用之，否则用静态 type
export function resolvePortType(
  spec: PortSpec,
  config?: Record<string, unknown>,
): PortType {
  if (spec.typeFromConfig && config) {
    const candidate = config[spec.typeFromConfig]
    if (isPortType(candidate)) return candidate
  }
  return spec.type
}
