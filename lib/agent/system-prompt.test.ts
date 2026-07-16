import { describe, expect, it } from "vitest"
import { assembleSystemPrompt, catalogSummary } from "./system-prompt"
import { pickSkill } from "./intent"
import { comicDramaSkill } from "./skills/comic-drama"

describe("system prompt assembly", () => {
  it("三段式:平台契约 + Skill 剧本/预设 + 项目现状", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "内容库:\n(空)\n工作流:\n(空)\n素材库:0 件",
    })
    expect(prompt).toContain("规划 Agent") // 人格
    expect(prompt).toContain("人工闸") // 铁律
    expect(prompt).toContain("generate_video_reference") // 节点目录投影
    expect(prompt).toContain("分镜组") // Skill 剧本
    expect(prompt).toContain("comic_episode") // 预设清单
    expect(prompt).toContain("项目现状")
  })

  it("catalogSummary 一行一节点,带端口签名", () => {
    const summary = catalogSummary()
    expect(summary).toContain("resolve_refs(引用解析)")
    expect(summary).toContain("images:image[]")
  })
})

describe("intent → skill", () => {
  it("单 Skill 直通,无需分类器", async () => {
    expect(await pickSkill("做一集斗破")).toBe(comicDramaSkill)
  })

  it("分类器抛错时回落第一个 Skill(无 key 可跑)", async () => {
    expect(
      await pickSkill("x", async () => {
        throw new Error("no api key")
      }),
    ).toBe(comicDramaSkill)
  })
})
