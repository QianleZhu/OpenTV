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

/// 节点可配置项的声明:驱动画布右侧配置抽屉的表单,也是 Agent 填参的契约
export type ConfigFieldOption = { value: string; label: string }

export type ConfigField = {
  name: string
  /// 表单显示名(中文)
  label: string
  kind: "text" | "textarea" | "number" | "boolean" | "select" | "assetRef"
  required?: boolean
  /// 新建节点时的初始值
  default?: string | number | boolean
  /// kind=select 的可选项
  options?: ConfigFieldOption[]
  /// 联动字段:可选项随另一个 config 字段的值切换(如 quality 档位随生图模型变)
  dependsOn?: string
  /// dependsOn 字段值 → 该值下的可选项;约定每组第一项是切换时的默认值
  optionsByValue?: Record<string, ConfigFieldOption[]>
  /// kind=number 的范围与步长
  min?: number
  max?: number
  step?: number
  placeholder?: string
}

/// 解析 select 字段在当前 config 下的有效可选项(联动字段按 dependsOn 的值切换)
export function effectiveOptions(
  field: ConfigField,
  config?: Record<string, unknown>,
): ConfigFieldOption[] {
  if (field.dependsOn && field.optionsByValue) {
    const parentValue = String(config?.[field.dependsOn] ?? "")
    const options = field.optionsByValue[parentValue]
    if (options) return options
    // 未知父值(如目录后来加的模型):退回第一组,保证表单不至于空白
    const first = Object.values(field.optionsByValue)[0]
    return first ?? field.options ?? []
  }
  return field.options ?? []
}

/// 三大类节点：结构（图的起点/终点）、功能（固定库）、扩展（逃生口）
export type NodeCategory = "structural" | "functional" | "extension"

/// 节点类型定义：目录里的一个「零件规格」
export type NodeTypeDef = {
  type: string
  category: NodeCategory
  label: string
  /// 一句话说明节点做什么(节点选择器卡片展示,也是 Agent 理解节点用途的文案)
  description: string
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
    description: "工作流的起点。接收灵感卡或输入参数,向下游提供本次生产的主题、角度与角色等结构化信息。",
    inputs: [],
    outputs: [{ name: "spec", type: "structured" }],
  },
  {
    type: "asset_input",
    category: "structural",
    label: "资产输入",
    description: "从资产库取一件素材(角色图、音色、片头等)喂进管线,是跨集物料一致性的关键。",
    inputs: [],
    // 输出类型由 kind 配置（image/audio/video）动态决定；image 为默认兜底
    outputs: [{ name: "asset", type: "image", typeFromConfig: "kind" }],
    configFields: [
      { name: "assetId", label: "资产", kind: "assetRef", required: true, placeholder: "资产 ID(资产库选择器待接入)" },
      {
        name: "kind",
        label: "资产类型",
        kind: "select",
        required: true,
        default: "image",
        options: [
          { value: "image", label: "图片" },
          { value: "audio", label: "音频" },
          { value: "video", label: "视频" },
        ],
      },
    ],
  },
  {
    type: "publish",
    category: "structural",
    label: "发布",
    description: "工作流的终点。接收最终成片,发布到选定的社交平台。",
    inputs: [{ name: "video", type: "video" }],
    outputs: [],
    configFields: [
      {
        name: "platform",
        label: "发布平台",
        kind: "select",
        default: "douyin",
        options: [
          { value: "douyin", label: "抖音" },
          { value: "kuaishou", label: "快手" },
          { value: "bilibili", label: "B 站" },
        ],
      },
    ],
  },

  // ── 功能节点（固定库）：稳定、可观测的标准能力 ──
  {
    type: "script",
    category: "functional",
    label: "文案",
    description: "根据灵感的主题与角度撰写本集文案,支持旁白、对话、解说等风格。",
    inputs: [{ name: "spec", type: "structured" }],
    outputs: [{ name: "text", type: "text" }],
    configFields: [
      {
        name: "style",
        label: "文案风格",
        kind: "select",
        default: "narration",
        options: [
          { value: "narration", label: "旁白" },
          { value: "dialogue", label: "对话" },
          { value: "commentary", label: "解说" },
        ],
      },
      {
        // 各 key 可用的模型不同(Evolink 按分组开通),用自由文本填精确模型 ID
        name: "model",
        label: "语言模型",
        kind: "text",
        placeholder: "留空用默认(gpt-5.1-chat)",
      },
      {
        // 默认 1 = 各模型通用安全值;部分新模型(如 gpt-5.1-chat)只接受 1
        name: "temperature",
        label: "温度",
        kind: "number",
        default: 1,
        min: 0,
        max: 2,
        step: 0.1,
      },
    ],
  },
  {
    type: "generate_image",
    category: "functional",
    label: "生图",
    description: "按文案或提示词生成画面,可选尺寸比例与质量档位。",
    inputs: [{ name: "prompt", type: "text" }],
    outputs: [{ name: "image", type: "image" }],
    configFields: [
      {
        name: "model",
        label: "生图模型",
        kind: "select",
        default: "gpt-image-2",
        options: [
          { value: "gpt-image-2", label: "GPT Image 2" },
          { value: "gemini-3.1-flash-image-preview", label: "Nano Banana 2(Gemini)" },
          { value: "doubao-seedream-4.5", label: "即梦 Seedream 4.5" },
        ],
      },
      {
        // 三个模型都支持比例格式(像素格式仅部分模型支持),统一用比例
        name: "size",
        label: "画幅",
        kind: "select",
        default: "9:16",
        options: [
          { value: "9:16", label: "9:16 竖屏" },
          { value: "16:9", label: "16:9 横屏" },
          { value: "1:1", label: "1:1 方形" },
        ],
      },
      {
        // 质量档位随模型不同(GPT: low/medium/high;Gemini/Seedream: 分辨率级);
        // 约定每组第一项为切换模型时的默认值
        name: "quality",
        label: "质量",
        kind: "select",
        default: "medium",
        dependsOn: "model",
        optionsByValue: {
          "gpt-image-2": [
            { value: "medium", label: "标准" },
            { value: "high", label: "高清" },
            { value: "low", label: "快速" },
          ],
          "gemini-3.1-flash-image-preview": [
            { value: "2K", label: "2K(默认)" },
            { value: "1K", label: "1K" },
            { value: "4K", label: "4K" },
            { value: "0.5K", label: "0.5K" },
          ],
          "doubao-seedream-4.5": [
            { value: "2K", label: "2K" },
            { value: "4K", label: "4K" },
          ],
        },
      },
    ],
  },
  {
    type: "generate_video",
    category: "functional",
    label: "生视频",
    description: "以图片为首帧生成动态视频片段,同时输出成片与封面帧。",
    inputs: [{ name: "image", type: "image" }],
    // 多类型多输出示例:成片 + 首帧封面
    outputs: [
      { name: "video", type: "video" },
      { name: "cover", type: "image" },
    ],
    configFields: [
      { name: "duration", label: "时长(秒)", kind: "number", default: 5, min: 1, max: 10, step: 1 },
    ],
  },
  {
    type: "tts",
    category: "functional",
    label: "配音",
    description: "把文案转成配音音频,可选音色与语速。",
    inputs: [{ name: "text", type: "text" }],
    outputs: [{ name: "audio", type: "audio" }],
    configFields: [
      {
        name: "voice",
        label: "音色",
        kind: "select",
        default: "female",
        options: [
          { value: "female", label: "女声" },
          { value: "male", label: "男声" },
        ],
      },
      { name: "speed", label: "语速", kind: "number", default: 1, min: 0.5, max: 2, step: 0.1 },
    ],
  },
  {
    type: "filter",
    category: "functional",
    label: "滤镜",
    description: "对画面应用统一滤镜预设,保持整条内容线的视觉风格一致。",
    inputs: [{ name: "image", type: "image" }],
    outputs: [{ name: "image", type: "image" }],
    configFields: [
      {
        name: "preset",
        label: "滤镜预设",
        kind: "select",
        default: "none",
        options: [
          { value: "none", label: "原片" },
          { value: "film", label: "胶片" },
          { value: "ink", label: "水墨" },
        ],
      },
    ],
  },
  {
    type: "compose",
    category: "functional",
    label: "剪辑合成",
    description: "把画面、配音、视频片段剪辑合成为最终成片。",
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
    description: "调用外部 HTTP 接口并返回结构化数据——固定节点库之外的第一个逃生口。",
    inputs: [],
    outputs: [{ name: "data", type: "structured" }],
    configFields: [
      { name: "url", label: "接口地址", kind: "text", required: true, placeholder: "https://…" },
      {
        name: "method",
        label: "请求方法",
        kind: "select",
        default: "GET",
        options: [
          { value: "GET", label: "GET" },
          { value: "POST", label: "POST" },
        ],
      },
    ],
  },
  {
    type: "agent",
    category: "extension",
    label: "Agent",
    description: "可配置提示词与温度的智能节点,把 AI 的灵活性塞进管线任意一环——第二个逃生口。",
    inputs: [{ name: "input", type: "structured" }],
    outputs: [{ name: "output", type: "structured" }],
    configFields: [
      { name: "prompt", label: "提示词", kind: "textarea", required: true, placeholder: "告诉这个 Agent 它要做什么…" },
      { name: "temperature", label: "温度", kind: "number", default: 0.7, min: 0, max: 2, step: 0.1 },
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

/// 按目录声明的 default 组装新节点的初始 config
export function buildInitialConfig(type: string): Record<string, unknown> {
  const fields = getNodeType(type)?.configFields ?? []
  const config: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.default !== undefined) config[field.name] = field.default
  }
  return config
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
