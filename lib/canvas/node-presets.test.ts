import { describe, expect, it } from "vitest"
import {
  NODE_PRESETS,
  buildPresetPrompt,
  defaultPresetParams,
  findNodePreset,
  nearestAspect,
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
      "swapModel",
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

describe("换人物(保留其余)", () => {
  const swap = findNodePreset("swapModel") as GeneratePreset

  it("明令逐格各自保留服装与手持物——不许把各格统一成同一套", () => {
    const p = swap.buildPrompt({})
    expect(p).toContain("逐格处理")
    expect(p).toContain("各自保留该格原有的服装与手持物")
    expect(p).toContain("不要把各格统一成同一套衣服")
  })

  it("只换人:姿态/构图/背景/光线/画幅都点名不许动", () => {
    const p = swap.buildPrompt({})
    for (const kept of ["姿态", "构图", "背景陈设", "光线", "画幅"]) {
      expect(p).toContain(kept)
    }
  })

  it("不指定画幅(要跟着源图比例走),但强制 4K", () => {
    expect(swap.defaults.aspectRatio).toBeUndefined()
    expect(swap.defaults.resolution).toBe("4K")
  })

  it("时间戳文字要保留——宫格图靠它对齐时间轴", () => {
    expect(swap.buildPrompt({})).toContain("时间戳文字原样保留")
  })

  it("声明两个槽位:图1=待改的图(源) / 图2=人物参考图(连线)", () => {
    expect(swap.refSlots).toHaveLength(2)
    expect(swap.refSlots![0]).toMatchObject({ from: "source" })
    expect(swap.refSlots![1]).toMatchObject({ from: "link" })
    // 缺料时的指引要说清怎么补,不能只说「缺参考图」
    expect(swap.refSlots![1].hint).toContain("连到")
  })

  it("提示词按槽位顺序点名图1/图2,并挡住「把图2 的服装也搬过来」这个常见跑偏", () => {
    const p = swap.buildPrompt({})
    expect(p).toContain("图1 是待修改的画面")
    expect(p).toContain("图2 是人物参考图")
    expect(p).toContain("不要采用图2 的服装、姿态与背景")
    expect(p).toContain("不要混入图1 原有人物的长相")
  })

  it("单图预设不声明槽位(声明了反而多一层要填的东西)", () => {
    expect(charViews.refSlots).toBeUndefined()
  })
})

describe("nearestAspect", () => {
  it("竖屏宫格图(1080×1920)选 9:16,不会被压成 16:9", () => {
    expect(nearestAspect(1080, 1920)).toBe("9:16")
  })

  it("横屏 1920×1080 选 16:9;接近方形选 1:1", () => {
    expect(nearestAspect(1920, 1080)).toBe("16:9")
    expect(nearestAspect(1000, 980)).toBe("1:1")
  })

  it("尺寸未知就返回 undefined(让调用方回落)", () => {
    expect(nearestAspect(undefined, undefined)).toBeUndefined()
    expect(nearestAspect(0, 100)).toBeUndefined()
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
