// 内容对象 API 的请求体校验(建/改共用)。schema 树与 lib/workflow/node-spec.ts 的 SchemaFieldRow 对齐。

import { z } from "zod"

const schemaFieldRow: z.ZodType = z.lazy(() =>
  z.object({
    key: z.string(),
    type: z.enum(["string", "number", "boolean", "array", "object", "json", "image", "audio", "video"]),
    description: z.string(),
    fields: z.array(schemaFieldRow).optional(),
    items: schemaFieldRow.optional(),
  }),
)

/// 新建:name + schema 必填,data 任意 JSON;kind/description 可空(null / 省略均可)
export const contentCreateBody = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.string().trim().max(40).nullish(),
  description: z.string().trim().max(500).nullish(),
  schema: z.array(schemaFieldRow),
  data: z.unknown(),
})

/// 更新:全部可选(至少给一个字段)
export const contentPatchBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    kind: z.string().trim().max(40).nullable(),
    description: z.string().trim().max(500).nullable(),
    schema: z.array(schemaFieldRow),
    data: z.unknown(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "没有要更新的字段" })
