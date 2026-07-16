import type { JSONSchema7 } from "ai"
import { modelOptions } from "@/lib/ai/model-registry"
import type { NodeActivity, SchemaFieldRow, WorkflowNodeDefinition } from "../node-spec"
// 只静态引入「声明用」的轻量数据(工具选项);ai SDK 与工具实现在 execute 里惰性引入,
// 避免客户端(经 node-catalog)把整个 AI SDK 打进包里。
import { AGENT_TOOL_OPTIONS } from "../agent-tool-options"

/// generateText 每步回调里我们真正用到的字段(结构化子集,不耦合 SDK 泛型)
type AgentStepInfo = {
  text: string
  toolCalls: readonly { toolName: string; input: unknown; toolCallId: string }[]
  toolResults: readonly { toolCallId: string; output: unknown }[]
}

const clip = (text: string, max = 800) =>
  text.length > max ? `${text.slice(0, max)}…` : text

/// 把一步生成结果整理成对用户可读的活动:调了哪些工具(入参→返回)+ 本步文本
function stepToActivity(step: AgentStepInfo, stepNo: number): NodeActivity {
  return {
    step: stepNo,
    tools: step.toolCalls.map((call) => ({
      name: call.toolName,
      input: call.input,
      output: step.toolResults.find((r) => r.toolCallId === call.toolCallId)?.output,
    })),
    text: step.text ? clip(step.text) : undefined,
  }
}

/// 把侧边栏配置的字段行组装成标准 JSON Schema(喂给 AI SDK 的 Output.object)。
/// 递归:object 展开子字段、array 展开元素结构,覆盖标量/数组/嵌套对象/任意 JSON。
export function buildAgentOutputSchema(rows: SchemaFieldRow[]): JSONSchema7 {
  return objectSchema(rows)
}

function objectSchema(rows: SchemaFieldRow[]): JSONSchema7 {
  const properties: Record<string, JSONSchema7> = {}
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) continue
    properties[key] = fieldSchema(row)
  }
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  }
}

/// 单个字段 → JSON Schema(递归下降)
function fieldSchema(node: SchemaFieldRow): JSONSchema7 {
  switch (node.type) {
    case "string":
    case "number":
    case "boolean":
      return withDescription({ type: node.type }, node)
    case "array":
      // items 缺省为空 schema({} = 任意元素),对应「未指定元素类型的数组」
      return withDescription(
        { type: "array", items: node.items ? fieldSchema(node.items) : {} },
        node,
      )
    case "object":
      return withDescription(objectSchema(node.fields ?? []), node)
    case "image":
    case "audio":
    case "video":
      // 媒体字段:与工作流媒体产物同形的 {url} 对象(通常媒体由生产写回,Agent 很少直接产)
      return withDescription(
        {
          type: "object",
          properties: { url: { type: "string" } },
          required: ["url"],
          additionalProperties: true,
        },
        node,
      )
    case "json":
    default:
      // 任意结构:不加 type 约束,靠 description 引导
      return withDescription({}, node)
  }
}

function withDescription(schema: JSONSchema7, node: SchemaFieldRow): JSONSchema7 {
  return node.description?.trim() ? { ...schema, description: node.description } : schema
}

function schemaRowsOf(config: Record<string, unknown>): SchemaFieldRow[] {
  const raw = config.outputSchema
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (row): row is SchemaFieldRow =>
      !!row && typeof row === "object" && typeof (row as SchemaFieldRow).key === "string",
  )
}

/* ---------------- 提示词模板注入 ---------------- */

type TemplateScope = { input: unknown; params: Record<string, unknown> }

/// 解析 {{ }} 里的表达式:
///   input / input.a.b.0    → 上游输入(可点号取字段)
///   params / params.topic  → 运行参数
///   topic(裸名)           → 便捷写法,等价 params.topic
function resolveTemplateExpr(expr: string, scope: TemplateScope): unknown {
  const segments = expr.split(".").map((s) => s.trim()).filter(Boolean)
  if (segments.length === 0) return undefined

  let value: unknown
  let rest: string[]
  if (segments[0] === "input") {
    value = scope.input
    rest = segments.slice(1)
  } else if (segments[0] === "params") {
    value = scope.params
    rest = segments.slice(1)
  } else {
    value = scope.params // 裸名视作参数键,如 {{topic}}
    rest = segments
  }

  for (const seg of rest) {
    if (value === null || value === undefined || typeof value !== "object") return undefined
    value = (value as Record<string, unknown>)[seg]
  }
  return value
}

/// 渲染用户提示词模板:把 {{expr}} 替换成上游数据(对象转 JSON 文本,缺失填空串)。
export function renderPromptTemplate(template: string, scope: TemplateScope): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, expr: string) => {
    const value = resolveTemplateExpr(expr.trim(), scope)
    if (value === undefined || value === null) return ""
    return typeof value === "string" ? value : JSON.stringify(value, null, 2)
  })
}

/// Agent:基于 Vercel AI SDK 的代理循环——配置提示词、挂载工具,
/// 模型自主决定调用哪些工具、调用几轮(上限 maxTurns),最后产出结构化结果。
/// 知识库挂载在知识库真实化后加入;MCP 工具经 AI SDK 的 MCP 客户端接入(后续)。
/// 无 AI 时回显输入(演示)。
export const agentNode: WorkflowNodeDefinition = {
  type: "agent",
  category: "extension",
  label: "Agent",
  description:
    "可配置提示词、可挂载工具的智能节点:模型自主调用工具完成任务,把 AI 的灵活性塞进管线任意一环。",
  inputs: [{ name: "input", type: "structured" }],
  // 输出二选一(不同时产出):开 JSON 出结构化 output,否则出纯文本 text。
  // showWhen 让画布只显示当前生效的那个端口,另一个不渲染、不能连线。
  outputs: [
    {
      name: "output",
      type: "structured",
      showWhen: { field: "jsonOutput", equals: true },
      // 结构由用户在页面上编排(outputSchema),下游据此感知字段
      schemaFromConfig: "outputSchema",
    },
    { name: "text", type: "text", showWhen: { field: "jsonOutput", equals: false } },
  ],
  configFields: [
    {
      // system 消息:定义角色与行为(稳定不变的那部分)
      name: "prompt",
      label: "系统提示词",
      kind: "textarea",
      required: true,
      placeholder: "定义 Agent 的角色与行为,如「你是资深小说家,文风沉浸…」",
    },
    {
      // user 消息模板:支持 {{input}}、{{input.字段路径}}、{{topic}} 注入上游数据;
      // 留空则把上游输入整体(JSON)喂给模型
      name: "userPrompt",
      label: "用户提示词",
      kind: "textarea",
      templated: true,
      placeholder:
        "留空=整体喂上游输入。支持注入:{{input}} 整个输入、{{input.字段.路径}} 取字段、{{topic}} 运行主题",
    },
    {
      name: "tools",
      label: "挂载工具",
      kind: "multiselect",
      default: [],
      options: AGENT_TOOL_OPTIONS,
    },
    {
      // 开启后由 json_schema 在框架层强制输出结构;关闭则输出纯文本
      name: "jsonOutput",
      label: "JSON 输出",
      kind: "boolean",
      default: false,
    },
    {
      name: "outputSchema",
      label: "输出字段定义",
      kind: "schemaFields",
      showWhen: { field: "jsonOutput", equals: true },
    },
    {
      // 存规范模型 ID,执行时经模型注册表解析成当前供应商的真实 ID
      name: "model",
      label: "语言模型",
      kind: "select",
      default: "gpt-5.1",
      options: modelOptions("chat"),
    },
    {
      name: "maxTurns",
      label: "最大工具轮次",
      kind: "number",
      default: 4,
      min: 1,
      max: 8,
      step: 1,
    },
    // 默认 1 = 各模型通用安全值;部分新模型只接受 1
    { name: "temperature", label: "温度", kind: "slider", default: 1, min: 0, max: 2, step: 0.1 },
  ],

  async execute(context) {
    // 输出端口由 jsonOutput 决定(与 showWhen 一致):开 → 结构化 output;关 → 纯文本 text。
    // execute 必须与端口一致,否则下游会连到一个运行时不产出的端口(收到 undefined)。
    const jsonOutput = context.config.jsonOutput === true
    const schemaRows = schemaRowsOf(context.config).filter((row) => row.key.trim())

    if (!context.agentModel) {
      // 演示:形状与真实路径一致——结构化给对象,文本给占位文案
      if (jsonOutput) {
        const stub =
          schemaRows.length > 0
            ? Object.fromEntries(schemaRows.map((row) => [row.key.trim(), `(演示)${row.description}`]))
            : { note: "(演示)Agent 未接入真实模型" }
        return { output: stub }
      }
      return { text: "(演示)Agent 未接入真实模型,这里是占位文本。" }
    }

    const prompt = context.config.prompt
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new Error("Agent 节点未配置提示词")
    }

    // ai SDK 与工具实现惰性引入:让静态引到本节点声明的客户端不必打包整个 SDK
    const { generateText, jsonSchema, Output, stepCountIs } = await import("ai")
    const { pickAgentTools } = await import("../agent-tools")

    // 规范模型 ID 直接交给 agentModel(内部按模型族解析 + 分派 SDK)
    const modelId = typeof context.config.model === "string" ? context.config.model : undefined
    const temperature =
      typeof context.config.temperature === "number" && context.config.temperature !== 1
        ? context.config.temperature
        : undefined
    const rawTurns = Number(context.config.maxTurns ?? 4)
    const maxTurns = Math.min(8, Math.max(1, Number.isFinite(rawTurns) ? rawTurns : 4))
    const tools = pickAgentTools(context.config.tools)

    // user 消息:有模板则按 {{}} 注入上游数据;留空则整体(JSON)喂进去。
    // 过滤掉引擎内部键(__ 前缀,如 content_input 的切片 map),不泄进提示词。
    const params = Object.fromEntries(
      Object.entries(context.inputParams).filter(([k]) => !k.startsWith("__")),
    )
    const scope = { input: context.inputs.input ?? null, params }
    const userTemplate =
      typeof context.config.userPrompt === "string" ? context.config.userPrompt.trim() : ""
    const userMessage = userTemplate
      ? renderPromptTemplate(userTemplate, scope)
      : JSON.stringify(scope, null, 2)

    // 每完成一步(可能含工具调用)就上报一次活动,让循环过程在画布上实时可见
    const emitActivity = context.emitActivity
    let stepNo = 0

    const common = {
      model: context.agentModel(modelId),
      system: prompt.trim(),
      prompt: userMessage,
      tools,
      // 工具调用循环上限:模型可以连续调工具,直到给出最终回答或触顶
      stopWhen: stepCountIs(maxTurns),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(emitActivity
        ? {
            onStepFinish: (step: AgentStepInfo) => {
              stepNo += 1
              emitActivity(stepToActivity(step, stepNo))
            },
          }
        : {}),
    }

    // 结构化输出:定义了字段 → json_schema 强制结构;未定义 → 自由 JSON(仍产出 output 端口)
    if (jsonOutput) {
      const output =
        schemaRows.length > 0
          ? Output.object({ schema: jsonSchema(buildAgentOutputSchema(schemaRows)) })
          : Output.json()
      const result = await generateText({ ...common, output })
      return { output: result.output as Record<string, unknown> }
    }

    // 纯文本输出
    const result = await generateText(common)
    return { text: result.text }
  },
}
