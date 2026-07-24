import { describe, expect, it } from "vitest"
import { assembleSystemPrompt } from "./system-prompt"
import { comicDramaSkill } from "./skills/comic-drama"
import { filmSkill } from "./skills/film"

describe("system prompt assembly", () => {
  it("平台契约:创作对话顾问定位 + 边界 + 渐进披露入口 + 项目现状", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "素材库:0 件",
    })
    expect(prompt).toContain("创作助手") // 人格
    expect(prompt).toContain("不搭建工作流") // 边界:不操作画布 / 不建节点
    expect(prompt).toContain("read_skill_resource") // 领域规范披露入口
    expect(prompt).toContain("项目现状")
    expect(prompt).toContain("素材库:0 件") // projectSummary 注入
    // 旧的搭图 / 内容库那套不该再出现
    expect(prompt).not.toContain("read_node_spec")
    expect(prompt).not.toContain("instantiate_workflow_preset")
  })

  it("领域包背景注入,不同 type 概览不同", () => {
    const comic = assembleSystemPrompt({ skill: comicDramaSkill, projectSummary: "(空)" })
    const film = assembleSystemPrompt({ skill: filmSkill, projectSummary: "(空)" })
    expect(comic).toContain(comicDramaSkill.overview)
    expect(film).toContain(filmSkill.overview)
  })

  it("技巧库:启用清单进 system,含 whenToUse,指向 read_skill", () => {
    const prompt = assembleSystemPrompt({
      skill: filmSkill,
      projectSummary: "(空)",
      promptSkills: [
        { id: "seed", name: "Seedance @图片N", whenToUse: "写参考图生视频提示词时用", description: "" },
      ],
    })
    expect(prompt).toContain("read_skill 按 id 取全文")
    expect(prompt).toContain("Seedance @图片N")
    expect(prompt).toContain("写参考图生视频提示词时用")
  })
})
