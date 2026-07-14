import { isSchemaFieldRow, type SchemaFieldRow, type WorkflowNodeDefinition } from "../node-spec"

/// 按配置的字段结构从原始响应里提取输出:声明了几个字段就取几个(顶层键),
/// 让 Interface 的输出对下游有确定的结构;未配置字段则原样返回整个响应。
function shapeToSchema(response: unknown, rows: SchemaFieldRow[]): unknown {
  const keys = rows.map((r) => r.key.trim()).filter(Boolean)
  if (keys.length === 0) return response
  if (!response || typeof response !== "object") return response
  const source = response as Record<string, unknown>
  const shaped: Record<string, unknown> = {}
  for (const key of keys) shaped[key] = source[key]
  return shaped
}

/// Interface:「永真」节点——纯 HTTP 调用,不依赖任何 AI 供应商,没配 key 也真的发请求
export const interfaceNode: WorkflowNodeDefinition = {
  type: "interface",
  category: "extension",
  label: "Interface",
  description: "调用外部 HTTP 接口并返回结构化数据——固定节点库之外的第一个逃生口。",
  inputs: [],
  // 输出结构由用户配置(接口返回啥自己填);execute 据此从响应里提取对应字段
  outputs: [{ name: "data", type: "structured", schemaFromConfig: "outputSchema" }],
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
    {
      name: "outputSchema",
      label: "输出字段定义",
      kind: "schemaFields",
    },
  ],

  async execute({ config }) {
    const url = config.url
    if (typeof url !== "string" || url.length === 0) {
      throw new Error("Interface 节点未配置接口地址")
    }
    const method = config.method === "POST" ? "POST" : "GET"
    const rows = Array.isArray(config.outputSchema)
      ? config.outputSchema.filter(isSchemaFieldRow)
      : []

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15_000)
    try {
      const response = await fetch(url, { method, signal: controller.signal })
      if (!response.ok) {
        throw new Error(`接口返回 HTTP ${response.status}`)
      }
      const data = (await response.json().catch(() => null)) as unknown
      if (data === null) throw new Error("接口未返回合法 JSON")
      return { data: shapeToSchema(data, rows) }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error("接口调用超时(15s)")
      }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  },
}
