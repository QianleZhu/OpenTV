import { describe, expect, it } from "vitest"
import { CONTENT_TEMPLATES, getTemplate } from "./templates"
import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

/// 按 key 找字段(便捷断言)
const field = (rows: SchemaFieldRow[] | undefined, key: string) =>
  rows?.find((r) => r.key === key)

describe("comic_drama template (漫剧内容模型合同)", () => {
  const template = getTemplate("comic_drama")!

  it("exists with top-level 标题/画风/角色/章节", () => {
    expect(template).toBeDefined()
    const keys = template.schema.map((r) => r.key)
    expect(keys).toEqual(["标题", "画风", "角色", "章节"])
  })

  it("角色 carries the reference key 名字, the anchors 参考图(image) and 音色(string)", () => {
    const roleFields = field(template.schema, "角色")?.items?.fields
    expect(field(roleFields, "名字")?.type).toBe("string")
    expect(field(roleFields, "参考图")?.type).toBe("image") // 人物一致性锚,生产写回
    expect(field(roleFields, "音色")?.type).toBe("string") // 规范音色 ID,声音一致性锚
  })

  it("分镜 carries 出场角色(string[]) referencing 角色.名字, and a 视频(video) write-back field", () => {
    const chapterFields = field(template.schema, "章节")?.items?.fields
    const shotFields = field(chapterFields, "分镜")?.items?.fields
    const cast = field(shotFields, "出场角色")
    expect(cast?.type).toBe("array")
    expect(cast?.items?.type).toBe("string")
    expect(field(shotFields, "视频")?.type).toBe("video") // 本镜成片,生产写回
    expect(field(shotFields, "时长秒")?.type).toBe("number")
    expect(field(chapterFields, "成片")?.type).toBe("video") // 整章拼接,生产写回
  })

  it("every template still has unique ids", () => {
    const ids = CONTENT_TEMPLATES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
