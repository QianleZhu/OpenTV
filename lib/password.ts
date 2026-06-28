import { z } from "zod"

export const passwordUpdateSchema = z
  .object({
    password: z
      .string()
      .min(8, "密码至少需要 8 个字符")
      .max(128, "密码不能超过 128 个字符"),
    confirmation: z.string(),
  })
  .refine((value) => value.password === value.confirmation, {
    message: "两次输入的密码不一致",
    path: ["confirmation"],
  })
