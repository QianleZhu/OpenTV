import { describe, expect, it } from "vitest"
import { contentCreateBody } from "./validation"
import { CONTENT_TEMPLATES } from "./templates"

describe("content validation", () => {
  it("accepts media-typed schema rows (image/audio/video)", () => {
    const parsed = contentCreateBody.safeParse({
      name: "测试",
      schema: [
        { key: "参考图", type: "image", description: "定妆照" },
        { key: "配音", type: "audio", description: "" },
        { key: "成片", type: "video", description: "" },
      ],
      data: {},
    })
    expect(parsed.success).toBe(true)
  })

  it("every built-in template schema passes body validation (contract cross-check)", () => {
    for (const template of CONTENT_TEMPLATES) {
      const parsed = contentCreateBody.safeParse({
        name: template.name,
        kind: template.id,
        schema: template.schema,
        data: {},
      })
      expect(parsed.success, `模板 ${template.id} 的 schema 未通过校验`).toBe(true)
    }
  })
})
