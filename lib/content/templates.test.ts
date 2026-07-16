import { describe, expect, it } from "vitest"
import { CONTENT_TEMPLATES, getTemplate } from "./templates"
import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

/// 按 key 找字段(便捷断言)
const field = (rows: SchemaFieldRow[] | undefined, key: string) =>
  rows?.find((r) => r.key === key)

describe("comic_drama template (漫剧内容模型合同)", () => {
  const template = getTemplate("comic_drama")!

  it("exists with top-level 标题/画风/角色/场景/章节", () => {
    expect(template).toBeDefined()
    const keys = template.schema.map((r) => r.key)
    expect(keys).toEqual(["标题", "画风", "角色", "场景", "章节"])
  })

  it("角色 carries the reference key 名字, the anchors 参考图(image)/音色(string)/音色样本(audio)", () => {
    const roleFields = field(template.schema, "角色")?.items?.fields
    expect(field(roleFields, "名字")?.type).toBe("string")
    expect(field(roleFields, "参考图")?.type).toBe("image") // 人物一致性锚(三视图),生产写回
    expect(field(roleFields, "音色")?.type).toBe("string") // 规范音色 ID,声音一致性锚
    expect(field(roleFields, "音色样本")?.type).toBe("audio") // 该角色的音色样本(@音频N 参考),生产写回
  })

  it("场景 carries 名字(引用键) and a 参考图(image) anchor", () => {
    const sceneFields = field(template.schema, "场景")?.items?.fields
    expect(field(sceneFields, "名字")?.type).toBe("string")
    expect(field(sceneFields, "描述")?.type).toBe("string")
    expect(field(sceneFields, "参考图")?.type).toBe("image") // 场景一致性锚,生产写回
  })

  it("章节由分镜组构成:一组 = 一次视频生成调用(4-15s),组内是带起止秒的分镜时间线", () => {
    const chapterFields = field(template.schema, "章节")?.items?.fields
    const groupFields = field(chapterFields, "分镜组")?.items?.fields
    expect(field(groupFields, "时长秒")?.type).toBe("number") // 单次调用总时长 4-15s
    expect(field(groupFields, "前情承接")?.type).toBe("string") // 剧情连贯性:上一组结束时的局面
    expect(field(groupFields, "场景")?.type).toBe("string") // 引用 → 场景.名字(一组≈一个场景语境)
    expect(field(groupFields, "视频")?.type).toBe("video") // 本组成片,生产写回

    const shotFields = field(groupFields, "分镜")?.items?.fields
    expect(field(shotFields, "起止秒")?.type).toBe("string") // 组内时间线,如 0-3s(亚秒转场在模型内部完成)
    expect(field(shotFields, "画面描述")?.type).toBe("string")
    expect(field(shotFields, "台词")?.type).toBe("string")
    const cast = field(shotFields, "出场角色")
    expect(cast?.type).toBe("array")
    expect(cast?.items?.type).toBe("string") // 引用 → 角色.名字

    expect(field(chapterFields, "成片")?.type).toBe("video") // 整章拼接,生产写回
  })

  it("every template still has unique ids", () => {
    const ids = CONTENT_TEMPLATES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
