// 内容对象的「路径选择」纯逻辑:沿 schema 树 / data 树按点号路径下降。
// 两处共用:content_input 绑定时快照输出 schema(selectSchemaAtPath),
// 运行时取数据切片(selectDataAtPath)。见 docs/specs/2026-07-14-content-library-design.md。

import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

const segmentsOf = (path: string) =>
  path.split(".").map((s) => s.trim()).filter(Boolean)

/// 沿 schema 树按路径下降到落点字段;数组段(数字下标)下降到元素定义(形状不变)。
/// 根被当作一个虚拟 object(fields = 顶层 schema)。路径非法返回 null。
function walkSchema(schema: SchemaFieldRow[], path: string): SchemaFieldRow | null {
  let node: SchemaFieldRow = { key: "", type: "object", description: "", fields: schema }
  for (const seg of segmentsOf(path)) {
    if (node.type === "object") {
      const found = (node.fields ?? []).find((f) => f.key.trim() === seg)
      if (!found) return null
      node = found
    } else if (node.type === "array") {
      if (!/^\d+$/.test(seg) || !node.items) return null
      node = node.items // 下标只影响数据,不影响 schema
    } else {
      return null
    }
  }
  return node
}

/// content_input 输出端口的字段定义:
///   整份文档(path 空)→ 顶层字段;对象 → 其 fields;iterate 的对象数组 → 元素 fields。
///   其余情形(标量、数组标量、非迭代数组)→ [](结构未知,下游无字段提示但仍出数据)。
export function selectSchemaAtPath(
  schema: SchemaFieldRow[],
  path: string,
  iterate: boolean,
): SchemaFieldRow[] {
  const node = walkSchema(schema, path)
  if (!node) return []
  if (iterate && node.type === "array") {
    return node.items?.type === "object" ? node.items.fields ?? [] : []
  }
  if (node.type === "object") return node.fields ?? []
  return []
}

/// 运行时取数据切片:沿 data 按路径下降;iterate 时(index 非空且落点是数组)取该元素。
export function selectDataAtPath(data: unknown, path: string, index?: number): unknown {
  let value: unknown = data
  for (const seg of segmentsOf(path)) {
    if (value === null || value === undefined || typeof value !== "object") return undefined
    value = (value as Record<string, unknown>)[seg]
  }
  if (index !== undefined && index !== null && Array.isArray(value)) return value[index]
  return value
}
