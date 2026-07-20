import { describe, expect, it } from "vitest"
import { assembleSystemPrompt, catalogSummary } from "./system-prompt"
import { comicDramaSkill } from "./skills/comic-drama"
import { filmSkill } from "./skills/film"

describe("system prompt assembly", () => {
  it("三段式:平台契约 + Skill 剧本/预设 + 项目现状", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "内容库:\n(空)\n工作流:\n(空)\n素材库:0 件",
    })
    expect(prompt).toContain("规划 Agent") // 人格
    expect(prompt).toContain("人工闸") // 铁律
    expect(prompt).toContain("read_node_spec") // 节点清单 + 详情都改由工具按需查
    expect(prompt).not.toContain("resolve_refs") // 连节点名录都不进系统提示词(用 read_node_spec 列)
    expect(prompt).not.toContain("images:image[]") // 端口详情也不在系统提示词
    expect(prompt).toContain("分镜组") // 技能包概览(L2)
    expect(prompt).toContain("storyboard-spec") // 规范清单(L3 manifest,不含全文)
    expect(prompt).toContain("read_skill_resource") // 披露入口提示
    expect(prompt).toContain("comic_episode") // 预设清单
    expect(prompt).toContain("项目现状")
  })

  it("技巧库:铁律把 keyframePrompt/videoPrompt 的提示词手艺指向 read_skill(技巧库),非仅结构规范", () => {
    const prompt = assembleSystemPrompt({
      skill: filmSkill,
      projectSummary: "(空)",
      promptSkills: [
        { id: "seed", name: "Seedance @图片N", whenToUse: "写参考图生视频提示词时用", description: "" },
      ],
    })
    expect(prompt).toContain("read_skill 取全文") // 技巧库披露入口(区别于 read_skill_resource)
    expect(prompt).toContain("Seedance @图片N") // 启用技巧清单
    expect(prompt).toContain("写参考图生视频提示词时用") // whenToUse 判据
    expect(prompt).toContain("videoPrompt") // 铁律把「写 videoPrompt 前先取手艺」写死
  })

  it("渐进式披露:清单只放摘要,不把规范全文塞进 system", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "内容库:\n(空)",
    })
    // 光影规范的正文关键句只应在 read_skill_resource 调取后出现,不在 system 里
    expect(prompt).not.toContain("速度线、粒子光效、冲击波")
  })

  it("手选 type → 各自的系统提示词(领域概览 + 预设清单不同,平台契约共享)", () => {
    const comic = assembleSystemPrompt({ skill: comicDramaSkill, projectSummary: "(空)" })
    const film = assembleSystemPrompt({ skill: filmSkill, projectSummary: "(空)" })
    // 微电影 type 的概览与预设
    expect(film).toContain("微电影")
    expect(film).toContain("film_production")
    // 漫剧 type 不含微电影预设,含自己的预设
    expect(comic).not.toContain("film_production")
    expect(comic).toContain("comic_episode")
    // 平台契约(BASE)两者共享
    expect(film).toContain("规划 Agent")
    expect(comic).toContain("规划 Agent")
  })

  it("catalogSummary:端口签名 + config 字段 + config 依赖标注", () => {
    const summary = catalogSummary()
    expect(summary).toContain("resolve_refs(引用解析)")
    expect(summary).toContain("images:image[]")
    expect(summary).toContain("配置") // 现在带配置字段(修复:Agent 才知道填什么参数)
    expect(summary).toContain("jsonOutput") // agent 的 config 字段可见
    expect(summary).toContain("仅当config.jsonOutput") // 端口的 config 依赖标注(修复:才不会连错端口)
  })
})
