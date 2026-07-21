import { describe, expect, it } from "vitest"
import { validateGraph, findDanglingRequiredInputs } from "@/lib/workflow/graph"
import { findTemplateIssues } from "@/lib/workflow/template-vars"
import { AGENT_SKILLS, getSkill, getPreset, listPagePresets } from "./index"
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

describe("product-promo 技能包(规范集 + 逐镜头蓝图预设)", () => {
  it("概览含三段式钩子/CTA、绑定 product_promo 模板、带 promo_shots 预设", () => {
    expect(productPromoSkill.overview).toContain("钩子")
    expect(productPromoSkill.overview).toContain("CTA")
    expect(productPromoSkill.contentTemplateId).toBe("product_promo")
    expect(productPromoSkill.presets.map((p) => p.id)).toContain("promo_shots")
  })

  it("promo_shots 蓝图:英雄图一致性 + img2img + 预览,过三道闸、内容 id 注入每条支线", () => {
    const preset = productPromoSkill.presets.find((p) => p.id === "promo_shots")!
    const graph = preset.build("content-x", preset.paramsSchema.parse({ shotCount: 2 }))
    expect(validateGraph(graph)).toEqual({ ok: true })
    expect(findDanglingRequiredInputs(graph)).toEqual([]) // prompt/text/首帧/预览输入都连上
    expect(findTemplateIssues(graph)).toEqual([]) // {{input.画面描述/衔接/时长秒/口播字幕}} 都在镜头切片
    // 英雄图 1 张 + 每镜 1 张 = shotCount+1 张生图;1 个聚合喂 img2img
    expect(graph.nodes.filter((n) => n.type === "generate_image").length).toBe(3)
    expect(graph.nodes.filter((n) => n.type === "aggregate_image").length).toBe(1)
    expect(graph.nodes.filter((n) => n.type === "generate_video_frames").length).toBe(2)
    // 每镜都 img2img off 英雄图(hero_agg.images → 各镜生图.images)
    const img2img = graph.edges.filter((e) => e.source === "hero_agg" && e.targetPort === "images")
    expect(img2img.length).toBe(2)
    // 预览:英雄图 + 每镜图/视频
    expect(graph.nodes.filter((n) => n.type === "preview_image").length).toBe(3)
    expect(graph.nodes.filter((n) => n.type === "preview_video").length).toBe(2)
    // content_input 绑定内容、逐镜选路径
    const inputs = graph.nodes.filter((n) => n.type === "content_input")
    expect(inputs.length).toBe(2)
    for (const n of inputs) expect(n.config?.contentObjectId).toBe("content-x")
    expect(inputs.map((n) => n.config?.selectorPath)).toEqual(["镜头.0", "镜头.1"])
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

describe("蓝图页面接入(getPreset / listPagePresets / deriveParams)", () => {
  it("listPagePresets 含 promo_shots + film_keyframe + film_production(有 deriveParams 才上页)", () => {
    const ids = listPagePresets().map((p) => p.presetId)
    expect(ids).toContain("promo_shots")
    expect(ids).toContain("film_keyframe")
    expect(ids).toContain("film_production")
  })

  it("getPreset 跨技能包按 id 找到预设", () => {
    expect(getPreset("promo_shots")?.skill.id).toBe("product_promo")
    expect(getPreset("comic_episode")?.skill.id).toBe("comic_drama")
    expect(getPreset("film_keyframe")?.skill.id).toBe("film")
    expect(getPreset("film_production")?.skill.id).toBe("film")
    expect(getPreset("nope")).toBeUndefined()
  })

  it("promo_shots.deriveParams 从内容镜头数推 shotCount(1..8)", () => {
    const preset = getPreset("promo_shots")!.preset
    const shot = (data: unknown) =>
      (preset.paramsSchema.parse(preset.deriveParams!(data)) as { shotCount: number }).shotCount
    expect(shot({ 镜头: [{}, {}, {}] })).toBe(3)
    expect(shot({ 镜头: new Array(12).fill({}) })).toBe(8) // 封顶 8
    expect(shot({})).toBe(1) // 无镜头兜底 1
  })
})

describe("film(微电影)技能包:规范集 + 哑生产蓝图预设", () => {
  it("概览讲微电影/分镜组/创作vs生产分离/两条线,绑定 film 模板,带 film_keyframe + film_production 预设", () => {
    // 分镜组核心约束(4-15s/组内多切=时间线提示词/非跨组剪辑)提到常驻概览,不依赖主动取 L3 规范
    for (const kw of ["微电影", "分镜组", "生产", "跨组剪辑", "4-15", "film_keyframe", "film_production"])
      expect(filmSkill.overview).toContain(kw)
    expect(filmSkill.contentTemplateId).toBe("film")
    // 顺序即流程:先定妆生图线,后视频生产线
    expect(filmSkill.presets.map((p) => p.id)).toEqual(["film_keyframe", "film_production"])
  })

  it("film_production 蓝图:零 agent、逐组编译提示词(无 extract/无手写 videoPrompt)、过三道闸(6 组 × 2 实体)", () => {
    const preset = filmSkill.presets.find((p) => p.id === "film_production")!
    const params = preset.paramsSchema.parse({ groupCount: 6, entities: ["巡岸者号", "渊蜓"] })
    const graph = preset.build("content-x", params)
    expect(validateGraph(graph)).toEqual({ ok: true })
    expect(findDanglingRequiredInputs(graph)).toEqual([])
    expect(findTemplateIssues(graph)).toEqual([])
    // 生产图零 agent 节点(创作 vs 生产分离的硬约束)
    expect(graph.nodes.filter((n) => n.type === "agent").length).toBe(0)
    // videoPrompt 改为自动编译:6 个 compile_film_prompt(每组一个),不再有 extract
    expect(graph.nodes.filter((n) => n.type === "compile_film_prompt").length).toBe(6)
    expect(graph.nodes.filter((n) => n.type === "extract").length).toBe(0)
    // 6 组 → 6 次参考图生视频;2 实体 → 2 个 asset_image;1 个 compose
    expect(graph.nodes.filter((n) => n.type === "generate_video_reference").length).toBe(6)
    expect(graph.nodes.filter((n) => n.type === "asset_image").length).toBe(2)
    expect(graph.nodes.filter((n) => n.type === "compose").length).toBe(1)
    // 整份内容只取一次(selectorPath 留空=整对象),内容 id 一致
    const srcs = graph.nodes.filter((n) => n.type === "content_input")
    expect(srcs.length).toBe(1)
    expect(srcs[0].config?.selectorPath).toBe("")
    expect(srcs[0].config?.contentObjectId).toBe("content-x")
    // 每个编译节点绑定不同分镜组序号 0..5
    const idx = graph.nodes
      .filter((n) => n.type === "compile_film_prompt")
      .map((n) => n.config?.groupIndex)
    expect(idx).toEqual([0, 1, 2, 3, 4, 5])
  })

  it("film_production.deriveParams 从内容推分镜组数与角色实体", () => {
    const preset = filmSkill.presets.find((p) => p.id === "film_production")!
    const p = preset.paramsSchema.parse(
      preset.deriveParams!({ shotGroups: [{}, {}, {}], characters: [{ name: "巡岸者号" }, { name: "渊蜓" }] }),
    ) as { groupCount: number; entities: string[]; videoModel: string }
    expect(p.groupCount).toBe(3)
    expect(p.entities).toEqual(["巡岸者号", "渊蜓"])
    expect(p.videoModel).toBe("seedance-ref") // 默认 Seedance
  })

  it("film_production:videoModel 可切 Kling O3(生视频节点 model 随之变)", () => {
    const preset = filmSkill.presets.find((p) => p.id === "film_production")!
    const graph = preset.build("content-x", preset.paramsSchema.parse({ groupCount: 2, videoModel: "kling-o3-ref" }))
    expect(validateGraph(graph)).toEqual({ ok: true })
    const models = graph.nodes
      .filter((n) => n.type === "generate_video_reference")
      .map((n) => n.config?.model)
    expect(models).toEqual(["kling-o3-ref", "kling-o3-ref"])
  })

  it("film_keyframe 定妆生图线:逐角色 content_input→extract(keyframePrompt)→生图→预览,过校验,零 agent,只用 gpt-image-2", () => {
    const preset = filmSkill.presets.find((p) => p.id === "film_keyframe")!
    const graph = preset.build("content-k", preset.paramsSchema.parse({ characterCount: 2 }))
    expect(validateGraph(graph)).toEqual({ ok: true })
    expect(findDanglingRequiredInputs(graph)).toEqual([]) // 生图 prompt / 预览图 输入都连上
    expect(findTemplateIssues(graph)).toEqual([])
    expect(graph.nodes.filter((n) => n.type === "agent").length).toBe(0)
    // 2 角色 → 2 生图 + 2 预览图
    expect(graph.nodes.filter((n) => n.type === "generate_image").length).toBe(2)
    expect(graph.nodes.filter((n) => n.type === "preview_image").length).toBe(2)
    for (const n of graph.nodes.filter((n) => n.type === "generate_image"))
      expect(n.config?.model).toBe("gpt-image-2")
    // content_input 逐角色选路径 + 一致内容 id;extract 取 keyframePrompt
    const src = graph.nodes.filter((n) => n.type === "content_input")
    expect(src.map((n) => n.config?.selectorPath)).toEqual(["characters.0", "characters.1"])
    for (const n of src) expect(n.config?.contentObjectId).toBe("content-k")
    expect(graph.nodes.filter((n) => n.type === "extract").map((n) => n.config?.path)).toEqual([
      "keyframePrompt",
      "keyframePrompt",
    ])
  })

  it("film_keyframe.deriveParams 从内容 characters 数推 characterCount(1..9)", () => {
    const preset = filmSkill.presets.find((p) => p.id === "film_keyframe")!
    const count = (data: unknown) =>
      (preset.paramsSchema.parse(preset.deriveParams!(data)) as { characterCount: number }).characterCount
    expect(count({ characters: [{}, {}, {}] })).toBe(3)
    expect(count({ characters: new Array(12).fill({}) })).toBe(9) // 封顶 9
    expect(count({})).toBe(1) // 无角色兜底 1
  })

  it("L3 只留 TYPE 专属结构规范;镜头/布光/剪辑/生图等手艺下沉到技巧库(去重)", () => {
    const ids = filmSkill.resources.map((r) => r.id)
    expect(ids).toEqual(["structure-spec"])
  })
})
