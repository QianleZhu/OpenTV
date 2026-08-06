import { describe, expect, it } from "vitest"
import { VIDEO_SCRIPT_SYSTEM, buildVideoScriptPrompt } from "./prompts"

const full = buildVideoScriptPrompt({ depth: "full", focus: "general" })
const quick = buildVideoScriptPrompt({ depth: "quick", focus: "general" })
const outfit = buildVideoScriptPrompt({ depth: "full", focus: "outfit" })

describe("拆解铁律(system)", () => {
  it("四条硬约束都在:只写看得见的 / 禁 IP 品牌 / 禁编造参数 / MM:SS", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("看得见")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不要写 IP 名")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不要编造技术参数")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("MM:SS")
  })

  it("明确要求「判断不了的」进不确定一节,而不是补全", () => {
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不确定")
    expect(VIDEO_SCRIPT_SYSTEM).toContain("不要补全")
  })
})

describe("证据层", () => {
  it("六节都在,且逐镜表格覆盖节奏所需的列", () => {
    for (const section of ["一、整体", "二、节奏", "三、画面", "四、声音", "五、表现形式", "六、不确定"]) {
      expect(full).toContain(section)
    }
    for (const column of ["镜号", "起-止", "时长", "景别", "机位与运镜", "转场"]) {
      expect(full).toContain(column)
    }
  })

  it("要求判断是否卡点(音乐重音 vs 剪辑点)——这是复刻节奏的关键", () => {
    expect(full).toContain("卡点")
    expect(full).toContain("未卡点")
  })

  it("速览与完整都保留证据层:速览砍的是篇幅,不是章节", () => {
    for (const section of ["二、节奏", "六、不确定"]) {
      expect(quick).toContain(section)
    }
  })
})

describe("改写层", () => {
  it("只有完整深度才输出可复用模板", () => {
    expect(full).toContain("七、可复用模板")
    expect(quick).not.toContain("七、可复用模板")
  })

  it("模板层要求可直接下发的提示词,且不得含 IP/品牌/人名", () => {
    expect(full).toContain("可直接下发的提示词")
    expect(full).toContain("不含 IP / 品牌 / 人名")
  })

  it("模板层的每句话必须能回溯到证据层,不确定的不许替用户拍板", () => {
    expect(full).toContain("必须能从前六节找到依据")
    expect(full).toContain("需自定")
  })
})

describe("穿搭侧重", () => {
  it("只有 outfit 才加服装呈现一节,并点名露出顺序与展示动作", () => {
    expect(outfit).toContain("服装呈现")
    expect(outfit).toContain("露出顺序")
    expect(outfit).toContain("转身")
    expect(full).not.toContain("服装呈现")
  })
})
