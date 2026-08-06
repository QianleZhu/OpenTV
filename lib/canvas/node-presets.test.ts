import { describe, expect, it } from "vitest"
import {
  NODE_PRESETS,
  buildPresetPrompt,
  defaultPresetParams,
  findNodePreset,
  presetsForSource,
  resolvePresetParams,
  visiblePresetParams,
  type GeneratePreset,
} from "./node-presets"

const charViews = findNodePreset("charViews") as GeneratePreset
const framesGrid = findNodePreset("framesGrid")!

describe("预设注册表", () => {
  it("每条预设的 key 唯一,且参数缺省值都在自己的选项里", () => {
    const keys = NODE_PRESETS.map((p) => p.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const preset of NODE_PRESETS) {
      for (const param of preset.params) {
        expect(param.options.map((o) => o.value)).toContain(param.default)
      }
    }
  })

  it("按源节点分菜单:图片节点看不到抽帧,视频节点只看到抽帧", () => {
    expect(presetsForSource("image").map((p) => p.key)).toEqual([
      "charViews",
      "evolveAfter3",
      "evolveBefore5",
    ])
    expect(presetsForSource("video").map((p) => p.key)).toEqual(["framesGrid"])
  })

  it("找不到 / 未指定 key 时返回 undefined(自由提示词节点走原路径)", () => {
    expect(findNodePreset(undefined)).toBeUndefined()
    expect(findNodePreset("nope")).toBeUndefined()
  })

  it("角色三视图强制 4K:五视图横排,2K 下每个视角不到 400px 会糊", () => {
    expect(charViews.defaults.resolution).toBe("4K")
    expect(charViews.defaults.aspectRatio).toBe("16:9")
  })

  it("抽帧宫格是本地动作,不该有提示词", () => {
    expect(framesGrid.action).toBe("framesGrid")
    expect(framesGrid).not.toHaveProperty("buildPrompt")
  })

  it("抽帧默认走智能选帧(固定间隔在静止镜头上会抽出一堆重复画面)", () => {
    expect(resolvePresetParams(framesGrid, null).mode).toBe("smart")
  })

  it("智能选帧的帧数都是网格友好的平方数,末行不留空", () => {
    const counts = framesGrid.params.find((p) => p.key === "count")!.options.map((o) => Number(o.value))
    expect(counts).toEqual([4, 9, 16, 25])
    for (const n of counts) expect(Number.isInteger(Math.sqrt(n))).toBe(true)
  })
})

describe("visiblePresetParams", () => {
  it("智能选帧只显示帧数,不显示间隔——调了没反应的控件不该出现", () => {
    const keys = visiblePresetParams(framesGrid, { mode: "smart" }).map((p) => p.key)
    expect(keys).toContain("count")
    expect(keys).not.toContain("interval")
  })

  it("固定间隔只显示间隔,不显示帧数", () => {
    const keys = visiblePresetParams(framesGrid, { mode: "interval" }).map((p) => p.key)
    expect(keys).toContain("interval")
    expect(keys).not.toContain("count")
  })

  it("无条件的参数(方式 / 时间戳)两种方式下都在", () => {
    for (const mode of ["smart", "interval"]) {
      const keys = visiblePresetParams(framesGrid, { mode }).map((p) => p.key)
      expect(keys).toContain("mode")
      expect(keys).toContain("stamp")
    }
  })

  it("没有 showWhen 的预设:全部参数照常显示", () => {
    expect(visiblePresetParams(charViews, null)).toHaveLength(charViews.params.length)
  })
})

describe("resolvePresetParams", () => {
  it("缺失或非法的参数一律回落缺省值——老画布少存一个字段不能崩", () => {
    expect(resolvePresetParams(charViews, { views: "wat" })).toEqual(defaultPresetParams(charViews))
    expect(resolvePresetParams(charViews, null)).toEqual(defaultPresetParams(charViews))
    expect(resolvePresetParams(charViews)).toEqual(defaultPresetParams(charViews))
  })

  it("合法参数原样保留", () => {
    expect(resolvePresetParams(charViews, { views: "three", outfit: "neutral" })).toEqual({
      views: "three",
      outfit: "neutral",
    })
  })
})

describe("buildPresetPrompt", () => {
  it("默认出五视图,并点名面部特写", () => {
    const prompt = buildPresetPrompt(charViews, defaultPresetParams(charViews))
    expect(prompt).toContain("五视图")
    expect(prompt).toContain("面部特写")
    expect(prompt).toContain("纯白背景")
  })

  it("切到三视图就不该再出现特写视角", () => {
    const prompt = buildPresetPrompt(charViews, { views: "three", outfit: "keep" })
    expect(prompt).toContain("三视图")
    expect(prompt).not.toContain("面部特写")
  })

  it("服装=中性基础衣:明确不保留原服装(否则会和后续穿搭图串味)", () => {
    const keep = buildPresetPrompt(charViews, { views: "five", outfit: "keep" })
    const neutral = buildPresetPrompt(charViews, { views: "five", outfit: "neutral" })
    expect(keep).toContain("与原图保持一致")
    expect(neutral).toContain("中性素色贴身基础衣")
    expect(neutral).toContain("不保留原服装")
  })

  it("无参数的预设(画面推演)照样能合成", () => {
    const evolve = findNodePreset("evolveAfter3") as GeneratePreset
    expect(evolve.params).toHaveLength(0)
    expect(buildPresetPrompt(evolve)).toContain("3 秒后")
  })
})
