import { describe, expect, it } from "vitest"
import {
  DEFAULT_VIDEO_SCRIPT_PROMPT,
  VIDEO_SCRIPT_SYSTEM,
  resolveVideoScriptPrompt,
} from "./prompts"

const P = DEFAULT_VIDEO_SCRIPT_PROMPT

describe("拆解铁律(system)", () => {
  it("说清「视频不会给生成模型」这个前提——写漏的东西最终会消失", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不会")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("生成模型只会看到你写的文字")
  })

  it("人物一律「主体人物」,且明令禁止描述长相与具体服装(后期要换)", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("主体人物")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("禁止描述长相")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("会被参考图替换")
  })

  it("四条硬约束都在:只写看得见的 / 禁 IP 品牌 / 禁编造参数 / MM:SS", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("看得见")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不要写 IP 名")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不要编造技术参数")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("MM:SS")
  })

  it("带完整术语表:景别/机位/运镜/转场/光线,且是行业标准词", () => {
    for (const term of ["景别", "机位角度", "运镜", "转场", "光线"]) {
      expect(VIDEO_SCRIPT_SYSTEM).toContain(term)
    }
    // 抽查几个 Seedance 原生词汇
    for (const term of ["面部特写", "中近景", "低角度仰拍", "环绕镜头", "希区柯克变焦", "逆光"]) {
      expect(VIDEO_SCRIPT_SYSTEM).toContain(term)
    }
  })

  it("动作颗粒度有明确定义和反例,不能只写「走动」", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("身体部位 + 方向 + 幅度 + 节奏")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("禁止只写")
  })
})

describe("默认提示词:前置条件 + 分镜描述", () => {
  it("五个【】标题都在,且不再要求编号小节", () => {
    for (const section of [
      "【场景与视觉】",
      "【节奏与音乐】",
      "【服装时间线】",
      "【视频分镜描述】",
      "【不确定】",
    ]) {
      expect(P).toContain(section)
    }
    expect(P).not.toContain("一、分镜表")
  })

  it("刻意不再出 Markdown 分镜表:表和分镜描述并存会让模型写两遍、还可能自相矛盾", () => {
    expect(P).toContain("不要另外再出分镜表")
    expect(P).not.toContain("| 镜号 |")
  })

  it("前置条件覆盖分镜描述塞不下的环境信息", () => {
    for (const field of ["空间", "地面与背景材质", "光线", "色调", "构图习惯", "主体数量"]) {
      expect(P).toContain(field)
    }
  })

  it("要求描述场景与光线——因为生成模型看不到原视频,这些只能靠文字传", () => {
    expect(P).toContain("生成模型看不到原视频")
    expect(P).toContain("主光方向")
    expect(P).toContain("色温")
  })

  it("要求判断卡点(音乐重音 vs 剪辑点),这是复刻节奏的关键", () => {
    expect(P).toContain("卡点")
    expect(P).toContain("未卡点")
  })
})

describe("服装时间线(防止换装被抹平)", () => {
  it("用抽象槽位编号,且明令不写外观", () => {
    expect(P).toContain("上装A")
    expect(P).toContain("上装B")
    expect(P).toContain("一律不写外观")
  })

  it("三种状态 + 换装点汇总都要求写", () => {
    for (const state of ["身穿", "手持展示", "换装点"]) {
      expect(P).toContain(state)
    }
  })

  it("说明漏了它的后果——这是它存在的唯一理由", () => {
    expect(P).toContain("全程同一套衣服")
  })

  it("分不清是新的一件还是同角度,进【不确定】而不是猜", () => {
    expect(P).toContain("分不清是新的一件")
  })

  it("SYSTEM 里把「外观不写」和「槽位必记」分开讲清", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("一律不写")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("是身穿还是手持")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("叙事骨架")
  })
})

describe("默认提示词:分镜描述(交付物)", () => {
  it("明令禁止 @视频N——参考视频不会喂给生成模型,那个引用没有对应物", () => {
    expect(P).toContain("禁止出现 @视频N")
  })

  it("逐镜一行,格式里带齐景别/机位/运镜/服装状态/动作/画面重点/转场", () => {
    expect(P).toContain("逐镜一行")
    for (const part of ["景别", "机位角度", "运镜", "身穿[", "手持[", "主体人物[", "画面重点", "转场"]) {
      expect(P).toContain(part)
    }
    expect(P).toContain("之和等于总时长")
  })

  it("每行强制带服装状态,并说明少了它换装就只能套同一件", () => {
    expect(P).toContain("每行都要写")
    expect(P).toContain("手持[无]")
    expect(P).toContain("整条片子套同一件衣服")
  })

  it("时间戳允许小数,并明确禁止凑整秒(快剪的镜头常短于 1 秒)", () => {
    expect(P).toContain("带一位小数")
    expect(P).toContain("不要为了好看凑整秒")
    expect(P).toMatch(/00:02\.4/)
  })

  it("点明同位置换装转场,那是这类穿搭视频的核心手法", () => {
    expect(P).toContain("同位置换装转场")
  })

  it("不许把原片的水印/账号/字幕复刻进去", () => {
    expect(P).toContain("水印")
    expect(P).toContain("平台标识")
  })

  it("形象与服装交给参考图,不许自己编 @图片N 的编号(编号由画布按连线锚定)", () => {
    expect(P).toContain("以参考图为准")
    expect(P).toContain("不要自己编 @图片N")
  })

  it("音乐用文字描述节奏,不写 @音频N(是否附原声由画布决定)", () => {
    expect(P).toContain("不要写 @音频N")
  })

  it("没依据的地方写「需自定」,不许替用户拍板", () => {
    expect(P).toContain("需自定")
  })

  it("15 秒上限写进提示词(与 trim/复刻同一个约定)", () => {
    expect(P).toContain("15 秒以内")
  })
})

describe("resolveVideoScriptPrompt", () => {
  it("空 / 空白 / 未传 → 回落默认", () => {
    expect(resolveVideoScriptPrompt(undefined)).toBe(P)
    expect(resolveVideoScriptPrompt(null)).toBe(P)
    expect(resolveVideoScriptPrompt("")).toBe(P)
    expect(resolveVideoScriptPrompt("   \n  ")).toBe(P)
  })

  it("用户改过就用他的(前后空白裁掉)", () => {
    expect(resolveVideoScriptPrompt("  只要分镜表  ")).toBe("只要分镜表")
  })
})
