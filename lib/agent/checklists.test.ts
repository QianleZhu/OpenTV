import { describe, expect, it } from "vitest"
import { CHECK_STAGES, STAGE_LABEL, checklistFor, isCheckStage } from "./checklists"

describe("自检清单", () => {
  it("每个阶段都有清单,且条目数量适中(太长模型会敷衍过去)", () => {
    for (const stage of CHECK_STAGES) {
      const items = checklistFor(stage)
      expect(items.length, stage).toBeGreaterThanOrEqual(5)
      expect(items.length, stage).toBeLessThanOrEqual(12)
    }
  })

  it("每条都得是可判定的问句 —— 判不了的条目等于没有条目", () => {
    for (const stage of CHECK_STAGES) {
      for (const item of checklistFor(stage)) {
        expect(item.trim(), `${stage}: ${item}`).not.toBe("")
        // 问号(中英文都算)或祈使式的「逐个/删掉/改掉」,总之要有明确动作
        expect(/[?？]|逐个|改掉|删掉/.test(item), `${stage}: ${item}`).toBe(true)
      }
    }
  })

  it("同一阶段内不能有重复条目", () => {
    for (const stage of CHECK_STAGES) {
      const items = checklistFor(stage)
      expect(new Set(items).size, stage).toBe(items.length)
    }
  })

  it("每个阶段都有展示名", () => {
    for (const stage of CHECK_STAGES) {
      expect(STAGE_LABEL[stage]?.trim()).toBeTruthy()
    }
  })

  it("isCheckStage 拦住任意字符串(stage 从模型的工具调用里来)", () => {
    expect(isCheckStage("script")).toBe(true)
    expect(isCheckStage("everything")).toBe(false)
    expect(isCheckStage(undefined)).toBe(false)
    expect(isCheckStage(null)).toBe(false)
  })
})
