// 节点开发规范(ComfyUI 范式):一个节点 = 声明 + 执行一体的自包含单元。
//
// 开发一个新节点:
//   1. 在 lib/workflow/nodes/ 下新建文件,导出一个 WorkflowNodeDefinition
//   2. 声明端口(inputs/outputs,端口类型决定画布上能连什么)与配置(configFields,驱动配置抽屉表单)
//   3. 实现 execute(ctx):普通节点直接算;要 AI 的节点用 ctx.ai(注入的能力网关);
//      ctx.ai 为 null(未配置供应商)时返回演示产物,保证无 key 也能跑通
//   4. 在 nodes/registry.ts 注册
// 引擎、画布、配置抽屉、Agent(未来)全部只认这份规范,不认具体实现。

import type { LanguageModel } from "ai"
import type { AiGateway } from "@/lib/ai/gateway"

/* ---------------- 端口类型系统 ---------------- */

export const PORT_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "structured",
  // 媒体数组:聚合节点把多个标量媒体收成一个数组端口(如多张参考图 → image[])。
  // 与标量严格区分(canConnect 走相等):image 不能直连 image[],必须过聚合节点。
  "image[]",
  "audio[]",
  "video[]",
] as const

/// 端口类型:在工作流图的边上流动的数据类型
export type PortType = (typeof PORT_TYPES)[number]

export function isPortType(value: unknown): value is PortType {
  return (
    typeof value === "string" &&
    (PORT_TYPES as readonly string[]).includes(value)
  )
}

/// 连接规则:上游输出类型必须等于下游输入类型(严格相等)
export function canConnect(outputType: PortType, inputType: PortType): boolean {
  return outputType === inputType
}

/// 端口声明:节点「吃什么、吐什么」的最小单元
export type PortSpec = {
  name: string
  type: PortType
  /// 仅输入端口:该输入「必须连线」才能跑(节点无对应 config 兜底,值只能来自上游)。
  /// 不进 validateGraph(手动画布存草稿允许半成品),由 findDanglingRequiredInputs 在
  /// Agent 搭建 / 触发运行时检查——防止 prompt 等悬空导致空跑或烧钱空生成。
  required?: boolean
  /// 端口类型可由该名称的 config 字段动态覆盖(如资产输入节点按 kind 决定输出类型)
  typeFromConfig?: string
  /// 条件显隐:仅当该 config 字段等于指定值时端口才存在
  /// (如 Agent 的「结构化 / 文本」输出二选一——开 JSON 出结构化,否则出文本)
  showWhen?: { field: string; equals: string | number | boolean }
  /// 结构化输出的字段结构(静态声明):固定形状节点在此写死自己吐什么,
  /// execute() 必须严格产出这些字段;下游据此感知 JSON 结构。
  schema?: SchemaFieldRow[]
  /// 结构化输出的字段结构(配置驱动):从该名称的 schemaFields 配置字段取——
  /// 输出由用户在页面上编排的节点用(如 Agent 的 outputSchema、Interface 的响应结构)。
  schemaFromConfig?: string
}

/// 解析端口的有效类型:若声明了 typeFromConfig 且 config 给出合法 PortType 则用之,否则用静态 type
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

/// 端口在当前 config 下是否存在。布尔开关按真值比较(缺省视为 false),
/// 因此未显式配置该字段时也能落到默认那一侧,不会出现「两个端口都消失」。
export function isPortVisible(
  spec: PortSpec,
  config?: Record<string, unknown>,
): boolean {
  if (!spec.showWhen) return true
  const { field, equals } = spec.showWhen
  const actual = config?.[field]
  if (typeof equals === "boolean") return Boolean(actual) === equals
  return actual === equals
}

/// 过滤出当前 config 下存在的端口(隐藏的端口不渲染句柄、不允许连线)
export function visiblePorts(
  specs: PortSpec[],
  config?: Record<string, unknown>,
): PortSpec[] {
  return specs.filter((spec) => isPortVisible(spec, config))
}

export function isSchemaFieldRow(value: unknown): value is SchemaFieldRow {
  return !!value && typeof value === "object" && typeof (value as SchemaFieldRow).key === "string"
}

/// 解析结构化输出端口的字段结构:优先取配置驱动(schemaFromConfig),否则取静态声明(schema);
/// 都没有或为空则返回 null(结构未知,如未配置的 Interface)。过滤掉空键行。
export function resolveOutputSchema(
  spec: PortSpec,
  config?: Record<string, unknown>,
): SchemaFieldRow[] | null {
  let rows: SchemaFieldRow[] | undefined
  if (spec.schemaFromConfig) {
    const raw = config?.[spec.schemaFromConfig]
    rows = Array.isArray(raw) ? raw.filter(isSchemaFieldRow) : undefined
  } else if (spec.schema) {
    rows = spec.schema
  }
  const cleaned = rows?.filter((row) => row.key.trim())
  return cleaned && cleaned.length > 0 ? cleaned : null
}

/* ---------------- 配置字段规范 ---------------- */

export type ConfigFieldOption = { value: string; label: string }

/// 结构化输出支持的字段类型:标量、数组、嵌套对象,以及任意 JSON(逃生口)。
/// 媒体类型(image/audio/video)用于内容文档的媒体字段(如角色.参考图、分镜.视频):
/// 值形状 = { url, assetId?, ... } 对象,与工作流媒体边上的产物同形——
/// 内容切片喂下游节点无需转换,生产写回原样落入。
export type SchemaFieldType =
  | "string"
  | "number"
  | "boolean"
  | "array"
  | "object"
  | "json"
  | "image"
  | "audio"
  | "video"

/// schemaFields 编辑器的一行 = 结构化输出里的一个字段,可递归嵌套:
/// - object 用 fields 展开子字段
/// - array 用 items 描述元素结构(元素也是一个字段定义,其 key 忽略)
/// - json 不加类型约束,任意结构靠 description 引导
export type SchemaFieldRow = {
  key: string
  type: SchemaFieldType
  description: string
  fields?: SchemaFieldRow[]
  items?: SchemaFieldRow
}

export type ConfigField = {
  name: string
  /// 表单显示名(中文)
  label: string
  kind:
    | "text"
    | "textarea"
    | "number"
    /// 拉动条:连续/离散取值,复用下方 min/max/step;适合温度、比例这类范围值
    | "slider"
    | "boolean"
    | "select"
    | "multiselect"
    | "schemaFields"
    | "assetRef"
    /// 绑定项目内的内容对象:选对象 + 路径 + 迭代,并把所选切片的 schema 快照进 config.outputSchema
    | "contentRef"
  required?: boolean
  /// 支持 {{}} 模板注入:配置抽屉会给这类字段挂上变量提示与语法检查(仅 textarea/text 有意义)
  templated?: boolean
  /// 条件显隐:仅当另一个 config 字段等于指定值时才在侧边栏展示
  showWhen?: { field: string; equals: string | number | boolean }
  /// 新建节点时的初始值(multiselect 为字符串数组)
  default?: string | number | boolean | readonly string[]
  /// kind=assetRef 专用:素材选择器按此类型过滤素材库(素材节点各自绑定一类)
  assetKind?: "image" | "audio" | "video"
  /// kind=select 的可选项
  options?: ConfigFieldOption[]
  /// 联动字段:可选项随另一个 config 字段的值切换(如 quality 档位随生图模型变)
  dependsOn?: string
  /// dependsOn 字段值 → 该值下的可选项;约定每组第一项是切换时的默认值
  optionsByValue?: Record<string, ConfigFieldOption[]>
  /// kind=number / slider 的范围与步长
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

/* ---------------- 节点定义规范 ---------------- */

/// 三大类节点:结构(图的起点/终点)、功能(固定库)、扩展(逃生口)
export type NodeCategory = "structural" | "functional" | "extension"

/// 节点声明(投影给画布/选择器/Agent 的部分,不含执行逻辑)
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

/// 节点执行上下文:引擎按图装配好再交给节点
export type ExecutionContext = {
  /// 按目标端口名装配好的上游产物
  inputs: Record<string, unknown>
  /// 节点配置(配置抽屉里填的)
  config: Record<string, unknown>
  /// 本次运行的硬输入(运行弹窗里填的)
  inputParams: Record<string, unknown>
}

/// 节点内部循环(如 Agent 的工具调用循环)向外汇报的一步「活动」。
/// 让循环过程对用户可见而非黑盒;临时事件,不落库。
export type NodeActivity = {
  /// 第几步(从 1 开始)
  step: number
  /// 本步调用的工具(含入参与返回);没有工具调用则为空数组
  tools: { name: string; input: unknown; output?: unknown }[]
  /// 本步产出的文本/思考(可能为空)
  text?: string
}

/// 运行时上下文 = 执行上下文 + 注入的能力。
/// ai 为 null 表示未配置供应商——需要 AI 的节点此时返回演示产物,不抛错。
export type NodeRuntimeContext = ExecutionContext & {
  /// 任务型生成能力(生图/视频/TTS/简单对话)
  ai: AiGateway | null
  /// 代理循环用的语言模型工厂(Vercel AI SDK),Agent 节点用它跑工具调用循环
  agentModel: ((modelId?: string) => LanguageModel) | null
  /// 汇报一步内部活动(引擎注入并转发到 SSE);无运行上下文(如测试)时为 undefined
  emitActivity?: (activity: NodeActivity) => void
  /// 当前节点在图中的 id(引擎注入);按节点取各自的输入切片时用(如 content_input)
  nodeId?: string
  /// 本次运行的项目 id / 运行 id(引擎从 meta 注入)。多数节点用不到;
  /// 产出为本地渲染文件、需自行传 OSS 的节点(如剪辑合成)用来拼 project 作用域的 key。
  projectId?: string
  runId?: string
  /// 视频合成渲染能力(引擎注入,内部走子进程 Remotion 渲染 → 传 OSS)。
  /// 供 compose 节点使用。节点文件【不得】import 渲染实现,否则会把 node 内置/Remotion 依赖
  /// 经 node-catalog 拖进客户端图(Turbopack 不支持 node: 内置 / esbuild 平台包)。
  renderVideo?: (opts: {
    projectId: string
    input: unknown
    codec?: "h264" | "h265"
  }) => Promise<{ url: string; durationSec: number; storageKey: string; width: number; height: number }>
}

/// 节点定义 = 声明 + 执行,一个文件一个节点(ComfyUI 范式)
export type WorkflowNodeDefinition = NodeTypeDef & {
  execute(context: NodeRuntimeContext): Promise<Record<string, unknown>>
}

