import { describe, expect, it } from "vitest"
import { PROMPT_REGISTRY, promptEntry, renderPromptTemplate, styleFieldKey } from "./registry"

describe("提示词注册表", () => {
  it("键唯一", () => {
    const keys = PROMPT_REGISTRY.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("默认值非空 —— 空默认意味着调用点会拿到空 system,直接产垃圾", () => {
    for (const e of PROMPT_REGISTRY) {
      expect(e.defaultBody.trim().length, e.key).toBeGreaterThan(50)
    }
  })

  it("声明的每个变量都真的出现在默认正文里(声明了却没用 = 注册表撒谎)", () => {
    for (const e of PROMPT_REGISTRY) {
      for (const v of e.variables) {
        expect(e.defaultBody, `${e.key} 缺 {{${v}}}`).toContain(`{{${v}}}`)
      }
    }
  })

  it("默认正文里不残留未声明的 {{变量}}(模板化改造漏了就在这暴露)", () => {
    for (const e of PROMPT_REGISTRY) {
      const found = [...e.defaultBody.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])
      for (const v of found) {
        expect(e.variables, `${e.key} 用了未声明的 {{${v}}}`).toContain(v)
      }
    }
  })

  it("画布侧关键提示词全部登记(脚本节点六步 + 参考图规则 + Agent 人设)", () => {
    for (const key of [
      "canvas.agent.system",
      "canvas.asset.system",
      "canvas.shots.system",
      "canvas.critique.system",
      "canvas.revise.system",
      "canvas.assetImage.system",
      "canvas.compose.system",
      "canvas.refRules",
    ]) {
      expect(promptEntry(key), key).toBeDefined()
      expect(promptEntry(key)!.module).toBe("canvas")
    }
  })

  it("键前缀与 module 一致(管理页按 module 分页签,分错了条目会去错页签)", () => {
    for (const e of PROMPT_REGISTRY) {
      const expected = e.key.startsWith("canvas.") ? "canvas" : "workflow"
      expect(e.module, e.key).toBe(expected)
    }
  })

  it("三个风格包 × 三个文字字段全部登记", () => {
    for (const style of ["webtoon", "news", "minimal"] as const) {
      for (const field of ["tone", "imageDirection", "characterSheetDirection"] as const) {
        expect(promptEntry(styleFieldKey(style, field)), `${style}.${field}`).toBeDefined()
      }
    }
  })
})

describe("renderPromptTemplate", () => {
  it("已提供的变量被替换", () => {
    expect(renderPromptTemplate("时长 {{targetSeconds}} 秒,口吻:{{tone}}", { targetSeconds: "60", tone: "克制" }))
      .toBe("时长 60 秒,口吻:克制")
  })

  it("未提供的变量原样保留(便于在产出里发现打错的变量名)", () => {
    expect(renderPromptTemplate("保留 {{unknown}}", {})).toBe("保留 {{unknown}}")
  })

  it("同一变量出现多次全部替换", () => {
    expect(renderPromptTemplate("{{a}}+{{a}}", { a: "x" })).toBe("x+x")
  })
})
