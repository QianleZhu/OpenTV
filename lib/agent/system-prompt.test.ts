import { describe, expect, it } from "vitest"
import { assembleSystemPrompt } from "./system-prompt"
import { comicDramaSkill } from "./skills/comic-drama"
import { filmSkill } from "./skills/film"

describe("system prompt assembly", () => {
  it("平台契约:创作对话顾问定位 + 边界 + 领域背景;不再有渐进披露 / 项目现状", () => {
    const prompt = assembleSystemPrompt({ skill: comicDramaSkill })
    expect(prompt).toContain("创作助手") // 人格
    expect(prompt).toContain("不搭建工作流") // 边界
    expect(prompt).toContain(comicDramaSkill.overview) // 领域背景(overview 内容原样注入)
    // assemble 不再拼接渐进披露 / 项目现状 这些段(段标题不应出现;overview 内部的旧字样另议)
    expect(prompt).not.toContain("可按需调取的领域规范")
    expect(prompt).not.toContain("已启用的技巧库")
    expect(prompt).not.toContain("## 项目现状")
  })

  it("领域包背景注入,不同 type 概览不同", () => {
    const comic = assembleSystemPrompt({ skill: comicDramaSkill })
    const film = assembleSystemPrompt({ skill: filmSkill })
    expect(comic).toContain(comicDramaSkill.overview)
    expect(film).toContain(filmSkill.overview)
  })

  it("「/」引用技巧全文 + 自定指令 进 system", () => {
    const prompt = assembleSystemPrompt({
      skill: filmSkill,
      instructions: "永远用热血中二口吻",
      referencedSkills: [{ name: "Seedance @图片N", body: "参考图必须用 @图片N 引用" }],
    })
    expect(prompt).toContain("本轮用户引用的技巧") // 引用段标题
    expect(prompt).toContain("Seedance @图片N")
    expect(prompt).toContain("参考图必须用 @图片N 引用") // 全文
    expect(prompt).toContain("永远用热血中二口吻") // 自定指令
  })
})
