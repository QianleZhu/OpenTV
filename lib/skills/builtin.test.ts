import { describe, expect, it } from "vitest"
import { BUILTIN_SKILLS } from "./builtin"
import { SKILL_CATEGORIES } from "./categories"

const VALID = new Set(SKILL_CATEGORIES.map((c) => c.value))

describe("内置技巧清单", () => {
  it("category 必须合法 —— 这批种子原本三条写的是 video,而合法值里根本没有它", () => {
    // 后果不是报错,是静默降级:落到「通用」,在按步骤过滤的选择器里一条都看不见。
    // 加上从来没人跑过种入命令,这批手艺在产品里等于不存在
    const bad = BUILTIN_SKILLS.filter((s) => !VALID.has(s.category))
    expect(bad.map((s) => `${s.name}: ${s.category}`)).toEqual([])
  })

  it("builtinKey 唯一且是 URL 安全的短横线格式(它是幂等种入的键)", () => {
    const keys = BUILTIN_SKILLS.map((s) => s.builtinKey)
    expect(new Set(keys).size).toBe(keys.length)
    for (const k of keys) expect(k).toMatch(/^[a-z0-9-]+$/)
  })

  it("whenToUse 必须写 —— Agent 靠它决定要不要 read_skill 取全文", () => {
    for (const s of BUILTIN_SKILLS) {
      expect(s.whenToUse.trim(), s.name).not.toBe("")
      // 写成触发式比写「是什么」更利于 Agent 判断
      expect(s.whenToUse, s.name).toMatch(/当|用于|需要/)
    }
  })

  it("name / description / body 都不能空,正文要有实质内容", () => {
    for (const s of BUILTIN_SKILLS) {
      expect(s.name.trim(), s.builtinKey).not.toBe("")
      expect(s.description.trim(), s.builtinKey).not.toBe("")
      expect(s.body.trim().length, s.builtinKey).toBeGreaterThan(200)
    }
  })

  it("每条都要带 few-shot 样例 —— 规则防差,样例才教好", () => {
    // 只给规则,模型产出的是「没有明显毛病的平庸」:它知道「写物理事实」,
    // 但不知道物理事实能具体到什么密度。样例是唯一能传递密度的东西
    for (const s of BUILTIN_SKILLS) {
      expect(s.body.includes("参考示例"), `${s.builtinKey} 缺 few-shot 样例`).toBe(true)
    }
  })

  it("正文里不能出现三反引号代码块(这些是模板字符串,转义过的下次编辑必被改坏)", () => {
    for (const s of BUILTIN_SKILLS) {
      expect(s.body.includes("```"), `${s.builtinKey} 正文里有代码块`).toBe(false)
    }
  })

  it("覆盖了管线的关键步骤,不是只堆在一个分类里", () => {
    const cats = new Set(BUILTIN_SKILLS.map((s) => s.category))
    for (const need of ["script", "shots", "image", "compose"]) {
      expect(cats.has(need as never), `缺少 ${need} 分类的内置技巧`).toBe(true)
    }
  })
})
