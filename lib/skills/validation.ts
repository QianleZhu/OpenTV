// Skills 模块 API 的请求体校验(zod)。与 content/validation 同范式。

import { z } from "zod"

export const skillCreateBody = z.object({
  name: z.string().min(1, "名称不能为空").max(120),
  description: z.string().max(500).optional(),
  whenToUse: z.string().max(500).optional(),
  category: z.string().max(40).optional(),
  body: z.string().min(1, "正文不能为空").max(200_000),
  source: z.enum(["user", "github"]).optional(),
})

export const skillUpdateBody = z
  .object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(500).optional(),
    whenToUse: z.string().max(500).optional(),
    category: z.string().max(40).optional(),
    body: z.string().min(1).max(200_000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "无可更新字段" })

export type SkillCreateBody = z.infer<typeof skillCreateBody>
export type SkillUpdateBody = z.infer<typeof skillUpdateBody>
