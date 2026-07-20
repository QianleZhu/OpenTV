// 把内容模板的 SchemaFieldRow[] 转成:
//  ① contentDataZod —— 一个 zod 校验器,校验 Agent 填的 data 是否符合该 TYPE 的 schema
//     (字段类型要对、**不能发明未声明的字段**);字段全 optional(允许增量填、人审补全),媒体字段可为 null。
//  ② outlineSchema —— 一份紧凑的字段大纲(带中文 description),放进 upsert_content 工具说明,
//     让 Agent 在调用「写入内容库」前就知道「只能往这些字段填值」(相当于把 json_schema 摆在它面前)。

import { z } from "zod"
import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

function fieldZod(f: SchemaFieldRow): z.ZodTypeAny {
  switch (f.type) {
    case "string":
      return z.string()
    case "number":
      return z.number()
    case "boolean":
      return z.boolean()
    case "array":
      return z.array(f.items ? fieldZod(f.items) : z.unknown())
    case "object":
      return objectZod(f.fields ?? [])
    case "image":
    case "audio":
    case "video":
      // 媒体值 = { url, ... } 对象(生产写回)或 null(创作时留空)
      return z.object({ url: z.string() }).passthrough().nullable()
    case "json":
    default:
      return z.unknown()
  }
}

function objectZod(fields: SchemaFieldRow[]): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const f of fields) shape[f.key] = fieldZod(f).nullable().optional()
  // strict:出现未声明的字段直接报错——逼 Agent 按 schema 填、别发明字段/用错 key
  return z.object(shape).strict()
}

/// 校验 data 是否符合内容 schema(TYPE 即规范)。字段可缺省,但类型要对、不能有未声明字段。
export function contentDataZod(fields: SchemaFieldRow[]): z.ZodTypeAny {
  return objectZod(fields)
}

/// 字段大纲(给 Agent 看的「json_schema」):key (type):中文说明,数组/对象递归缩进。
export function outlineSchema(fields: SchemaFieldRow[]): string {
  const walk = (fs: SchemaFieldRow[], depth: number): string =>
    fs
      .map((f) => {
        const pad = "  ".repeat(depth)
        const t =
          f.type === "array"
            ? `${f.items?.type === "object" ? "object" : (f.items?.type ?? "any")}[]`
            : f.type
        let line = `${pad}- ${f.key} (${t})${f.description ? ":" + f.description : ""}`
        if (f.type === "object" && f.fields) line += "\n" + walk(f.fields, depth + 1)
        if (f.type === "array" && f.items?.type === "object" && f.items.fields)
          line += "\n" + walk(f.items.fields, depth + 1)
        return line
      })
      .join("\n")
  return walk(fields, 0)
}
