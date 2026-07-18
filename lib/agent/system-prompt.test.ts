import { describe, expect, it, vi } from "vitest"
import { assembleSystemPrompt, catalogSummary } from "./system-prompt"
import { pickSkill, resolveSkill, conversationWindow } from "./intent"
import { comicDramaSkill } from "./skills/comic-drama"
import { productPromoSkill } from "./skills/product-promo"

describe("system prompt assembly", () => {
  it("三段式:平台契约 + Skill 剧本/预设 + 项目现状", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "内容库:\n(空)\n工作流:\n(空)\n素材库:0 件",
    })
    expect(prompt).toContain("规划 Agent") // 人格
    expect(prompt).toContain("人工闸") // 铁律
    expect(prompt).toContain("generate_video_reference") // 节点目录投影
    expect(prompt).toContain("分镜组") // 技能包概览(L2)
    expect(prompt).toContain("storyboard-spec") // 规范清单(L3 manifest,不含全文)
    expect(prompt).toContain("read_skill_resource") // 披露入口提示
    expect(prompt).toContain("comic_episode") // 预设清单
    expect(prompt).toContain("项目现状")
  })

  it("渐进式披露:清单只放摘要,不把规范全文塞进 system", () => {
    const prompt = assembleSystemPrompt({
      skill: comicDramaSkill,
      projectSummary: "内容库:\n(空)",
    })
    // 光影规范的正文关键句只应在 read_skill_resource 调取后出现,不在 system 里
    expect(prompt).not.toContain("速度线、粒子光效、冲击波")
  })

  it("领域未定(skill=null):进入'了解需求'引导,列出可选领域,不挂技能包规范清单", () => {
    const prompt = assembleSystemPrompt({ skill: null, projectSummary: "内容库:\n(空)" })
    expect(prompt).toContain("还未确定创作领域")
    expect(prompt).toContain("产品宣传片") // 列出可选领域(name)
    expect(prompt).toContain("漫剧 / 连续剧")
    expect(prompt).not.toContain("storyboard-spec") // 无技能包 → 无 L3 规范清单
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

describe("intent → skill", () => {
  it("无分类器时回落默认(第一个 Skill)", async () => {
    expect(await pickSkill("做一集斗破")).toBe(comicDramaSkill)
  })

  it("把领域菜单(id+whenToUse)传给分类器,读结构化 domainId", async () => {
    const classify = vi.fn(async (input: { domains: { id: string }[] }) => {
      expect(input.domains.map((d) => d.id)).toEqual(["comic_drama", "product_promo", "film"])
      return { domainId: "product_promo" }
    })
    expect(await pickSkill("做个广告", classify)).toBe(productPromoSkill)
    expect(classify).toHaveBeenCalledOnce()
  })

  it("分类器命中 product_promo → 路由到产品宣传片", async () => {
    expect(await pickSkill("帮我做一条耳机广告片", async () => ({ domainId: "product_promo" }))).toBe(
      productPromoSkill,
    )
  })

  it("分类器判定 none(还没表达制作需求)→ 未定(null)", async () => {
    expect(await pickSkill("你好", async () => ({ domainId: "none" }))).toBeNull()
  })

  it("分类器返回未知 id → 视为未定(null),不硬套领域", async () => {
    expect(await pickSkill("x", async () => ({ domainId: "unknown_domain" }))).toBeNull()
  })

  it("分类器抛错时回落第一个 Skill(无 key 可跑)", async () => {
    expect(
      await pickSkill("x", async () => {
        throw new Error("no api key")
      }),
    ).toBe(comicDramaSkill)
  })
})

describe("resolveSkill(对话级锁定)", () => {
  it("已锁定且技能包仍在 → 直接复用,不分类(changed=false)", async () => {
    const classify = vi.fn(async () => ({ domainId: "should-not-run" }))
    const { skill, changed } = await resolveSkill({
      lockedSkillId: "comic_drama",
      conversation: "随便说点什么",
      classify,
    })
    expect(skill).toBe(comicDramaSkill)
    expect(changed).toBe(false)
    expect(classify).not.toHaveBeenCalled()
  })

  it("未锁定 → 分类并标记 changed(供落库锁定)", async () => {
    const { skill, changed } = await resolveSkill({
      lockedSkillId: null,
      conversation: "做一集斗破",
    })
    expect(skill).toBe(comicDramaSkill)
    expect(changed).toBe(true)
  })

  it("未锁定 + 分类器命中 → 锁定到该技能包(changed)", async () => {
    const { skill, changed } = await resolveSkill({
      lockedSkillId: null,
      conversation: "做一条产品广告",
      classify: async () => ({ domainId: "product_promo" }),
    })
    expect(skill).toBe(productPromoSkill)
    expect(changed).toBe(true)
  })

  it("需求未明(分类器 none)→ 不锁定,保持通用对话(skill=null, changed=false)", async () => {
    const { skill, changed } = await resolveSkill({
      lockedSkillId: null,
      conversation: "你好",
      classify: async () => ({ domainId: "none" }),
    })
    expect(skill).toBeNull()
    expect(changed).toBe(false)
  })

  it("锁定 id 已失效(技能包被删)→ 回落分类并标记 changed", async () => {
    const { skill, changed } = await resolveSkill({
      lockedSkillId: "ghost-skill",
      conversation: "x",
    })
    expect(skill).toBe(comicDramaSkill)
    expect(changed).toBe(true)
  })
})

describe("conversationWindow(意图分类的最近对话窗口)", () => {
  it("压成 用户/AI 多行", () => {
    const w = conversationWindow([
      { role: "user", text: "你好" },
      { role: "assistant", text: "你想做哪类视频?" },
      { role: "user", text: "耳机广告" },
    ])
    expect(w).toBe("用户: 你好\nAI: 你想做哪类视频?\n用户: 耳机广告")
  })

  it("只取最后 maxTurns 条(丢更早的),并过滤窗口内的空文本", () => {
    const w = conversationWindow(
      [
        { role: "user", text: "老早的话" }, // maxTurns=3 → 被丢
        { role: "assistant", text: "  " }, // 窗口内空文本 → 被过滤
        { role: "user", text: "做玄幻漫剧" },
        { role: "user", text: "主角是炼药师" },
      ],
      { maxTurns: 3 },
    )
    expect(w).toBe("用户: 做玄幻漫剧\n用户: 主角是炼药师")
  })

  it("超长按 maxChars 从尾部截断(保留最新)", () => {
    const w = conversationWindow([{ role: "user", text: "x".repeat(50) }], { maxChars: 10 })
    expect(w.length).toBe(10)
  })
})
