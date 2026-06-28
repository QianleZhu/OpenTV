import { describe, expect, it } from "vitest"
import { passwordUpdateSchema } from "./password"

describe("passwordUpdateSchema", () => {
  it("accepts matching passwords between 8 and 128 characters", () => {
    expect(
      passwordUpdateSchema.parse({
        password: "correct-horse",
        confirmation: "correct-horse",
      }),
    ).toEqual({
      password: "correct-horse",
      confirmation: "correct-horse",
    })
  })

  it("rejects short passwords", () => {
    expect(() =>
      passwordUpdateSchema.parse({ password: "short", confirmation: "short" }),
    ).toThrow("至少需要 8 个字符")
  })

  it("rejects mismatched confirmation", () => {
    expect(() =>
      passwordUpdateSchema.parse({
        password: "correct-horse",
        confirmation: "different-password",
      }),
    ).toThrow("两次输入的密码不一致")
  })
})
