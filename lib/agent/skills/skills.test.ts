import { describe, expect, it } from "vitest"
import { validateGraph } from "@/lib/workflow/graph"
import { AGENT_SKILLS, getSkill } from "./index"
import { comicDramaSkill } from "./comic-drama"
import { productPromoSkill } from "./product-promo"
import { filmSkill } from "./film"

describe("agent skills registry", () => {
  it("has unique ids + whenToUse, 漫剧/产品宣传片/电影 均注册", () => {
    const ids = AGENT_SKILLS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(getSkill("comic_drama")).toBe(comicDramaSkill)
    expect(getSkill("product_promo")).toBe(productPromoSkill)
    expect(getSkill("film")).toBe(filmSkill)
    // whenToUse 是分类判据,不能重叠
    const whens = AGENT_SKILLS.map((s) => s.whenToUse)
    expect(new Set(whens).size).toBe(whens.length)
    // 第 0 个是分类兜底,应为更成熟的漫剧
    expect(AGENT_SKILLS[0]).toBe(comicDramaSkill)
  })

  it("every skill carries a non-trivial overview + at least one resource", () => {
    for (const skill of AGENT_SKILLS) {
      expect(skill.overview.length).toBeGreaterThan(200)
      expect(skill.resources.length).toBeGreaterThan(0)
    }
  })

  it("resources:id 唯一、每份都能加载出非空正文", async () => {
    for (const skill of AGENT_SKILLS) {
      const ids = skill.resources.map((r) => r.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const r of skill.resources) {
        const body = await r.load()
        expect(typeof body).toBe("string")
        expect(body.length).toBeGreaterThan(50)
      }
    }
  })
})

describe("comic-drama 技能包(渐进式披露)", () => {
  it("L2 概览:定向约定进 overview(分镜组 / 人工闸确认 / 两张预设),细节不塞进来", () => {
    for (const keyword of ["分镜组", "确认", "comic_prep", "comic_episode"]) {
      expect(comicDramaSkill.overview).toContain(keyword)
    }
  })

  it("L3 规范:生图/分镜/光影等成为可按需调取的资源,分镜细节从概览下沉到规范", async () => {
    const byId = new Map(comicDramaSkill.resources.map((r) => [r.id, r]))
    for (const id of [
      "storyboard-spec",
      "image-gen-spec",
      "lighting-spec",
      "video-prompt-spec",
      "voice-spec",
      "consistency-spec",
    ]) {
      expect(byId.has(id)).toBe(true)
    }
    const storyboard = await byId.get("storyboard-spec")!.load()
    for (const keyword of ["前情承接", "出场角色"]) {
      expect(storyboard).toContain(keyword)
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

describe("product-promo 技能包(纯规范集,无预设 → 自由搭图)", () => {
  it("概览含三段式钩子/CTA、绑定 product_promo 模板、presets 为空", () => {
    expect(productPromoSkill.overview).toContain("钩子")
    expect(productPromoSkill.overview).toContain("CTA")
    expect(productPromoSkill.contentTemplateId).toBe("product_promo")
    expect(productPromoSkill.presets).toEqual([])
  })

  it("规范覆盖脚本/镜头/生图/光影/节奏/CTA", () => {
    const ids = productPromoSkill.resources.map((r) => r.id)
    for (const id of [
      "script-spec",
      "shotlist-spec",
      "image-gen-spec",
      "lighting-spec",
      "pacing-spec",
      "cta-spec",
    ]) {
      expect(ids).toContain(id)
    }
  })
})

describe("film 技能包(纯规范集,无预设 → 自由搭图)", () => {
  it("概览含三幕结构、绑定 film 模板、presets 为空", () => {
    expect(filmSkill.overview).toContain("三幕")
    expect(filmSkill.contentTemplateId).toBe("film")
    expect(filmSkill.presets).toEqual([])
  })

  it("规范覆盖三幕/剧本/镜头/光影/调色/声音", () => {
    const ids = filmSkill.resources.map((r) => r.id)
    for (const id of [
      "three-act-spec",
      "screenplay-spec",
      "shot-design-spec",
      "lighting-spec",
      "color-spec",
      "sound-spec",
    ]) {
      expect(ids).toContain(id)
    }
  })
})
