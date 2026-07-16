import { describe, expect, it } from "vitest"
import { validateGraph } from "@/lib/workflow/graph"
import { AGENT_SKILLS, getSkill } from "./index"
import { comicDramaSkill } from "./comic-drama"

describe("agent skills registry", () => {
  it("has unique ids and comic-drama registered", () => {
    const ids = AGENT_SKILLS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(getSkill("comic_drama")).toBe(comicDramaSkill)
  })

  it("every skill carries a non-trivial system fragment", () => {
    for (const skill of AGENT_SKILLS) {
      expect(skill.system.length).toBeGreaterThan(200)
    }
  })
})

describe("comic-drama skill(漫剧领域剧本)", () => {
  it("system 片段编码了核心约定:分镜组/前情承接/一致性/人工闸", () => {
    for (const keyword of ["分镜组", "前情承接", "出场角色", "确认"]) {
      expect(comicDramaSkill.system).toContain(keyword)
    }
  })

  it("前置素材预设:按角色/场景数生成的图必过校验,内容 id 注入每个 content_input", () => {
    const preset = comicDramaSkill.presets.find((p) => p.id === "comic_prep")!
    const params = preset.paramsSchema.parse({
      roles: [
        { index: 0, voiceId: "qingnian-male-1" },
        { index: 1, voiceId: "shaonv-female-1" },
      ],
      scenes: [{ index: 0 }],
    })
    const graph = preset.build("content-x", params)
    expect(validateGraph(graph)).toEqual({ ok: true })
    const inputs = graph.nodes.filter((n) => n.type === "content_input")
    expect(inputs.length).toBe(3) // 2 角色 + 1 场景
    for (const n of inputs) expect(n.config?.contentObjectId).toBe("content-x")
    // 每个角色一条三视图支线 + 一条音色样本支线
    expect(graph.nodes.filter((n) => n.type === "tts").length).toBe(2)
    expect(graph.nodes.filter((n) => n.type === "generate_image").length).toBe(3)
  })

  it("整集生产预设:按分镜组数生成的图必过校验,链式解析结构完整", () => {
    const preset = comicDramaSkill.presets.find((p) => p.id === "comic_episode")!
    const params = preset.paramsSchema.parse({ chapterIndex: 0, groupCount: 2 })
    const graph = preset.build("content-y", params)
    expect(validateGraph(graph)).toEqual({ ok: true })
    expect(graph.nodes.filter((n) => n.type === "resolve_refs").length).toBe(4) // 每组 角色+场景 两次 JOIN
    expect(graph.nodes.filter((n) => n.type === "generate_video_reference").length).toBe(2)
    const scripts = graph.nodes.filter((n) => n.type === "content_input" && String(n.config?.selectorPath).includes("分镜组"))
    expect(scripts.map((n) => n.config?.selectorPath)).toEqual(["章节.0.分镜组.0", "章节.0.分镜组.1"])
  })

  it("预设参数不合法直接拒绝(zod)", () => {
    const preset = comicDramaSkill.presets.find((p) => p.id === "comic_episode")!
    expect(() => preset.paramsSchema.parse({ chapterIndex: -1, groupCount: 0 })).toThrow()
  })
})
