import { describe, expect, it } from "vitest"
import { assembleSystemPrompt } from "./system-prompt"

describe("system prompt assembly", () => {
  it("平台契约:创作对话顾问定位 + 边界;不注入领域包 / 渐进披露 / 项目现状", () => {
    const prompt = assembleSystemPrompt({})
    expect(prompt).toContain("创作助手") // 人格
    expect(prompt).toContain("不搭建工作流") // 边界:建节点/连线/搭工作流仍然不能
    // 但**能改被引用的那个节点** —— update_node 早就上线了,人设里却一直写着
    // 「不操作画布」,两句话打架,模型会照前一句拒绝用户。这条盯着别再写回去
    expect(prompt).toContain("update_node")
    expect(prompt).not.toContain("不操作画布")
    // 领域包 / 渐进披露 / 项目现状 都已移除
    expect(prompt).not.toContain("可按需调取的领域规范")
    expect(prompt).not.toContain("已启用的技巧库")
    expect(prompt).not.toContain("## 项目现状")
  })

  it("「/」引用技巧全文 + 自定指令 进 system", () => {
    const prompt = assembleSystemPrompt({
      instructions: "永远用热血中二口吻",
      referencedSkills: [{ name: "Seedance @图片N", body: "参考图必须用 @图片N 引用" }],
    })
    expect(prompt).toContain("本轮用户引用的技巧") // 引用段标题
    expect(prompt).toContain("Seedance @图片N")
    expect(prompt).toContain("参考图必须用 @图片N 引用") // 全文
    expect(prompt).toContain("永远用热血中二口吻") // 自定指令
  })

  it("缺省(无引用、无指令)只有平台契约", () => {
    const prompt = assembleSystemPrompt({})
    expect(prompt).not.toContain("本轮用户引用的技巧")
    expect(prompt).not.toContain("创作者自定指令")
  })
})
