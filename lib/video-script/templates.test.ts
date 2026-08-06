import { describe, expect, it } from "vitest"
import {
  DEFAULT_TEMPLATE_KEY,
  SCRIPT_TEMPLATES,
  findScriptTemplate,
  resolveScriptPrompt,
  scriptTemplateOptions,
} from "./templates"

const byKey = (k: string) => SCRIPT_TEMPLATES.find((t) => t.key === k)!
const general = byKey("general")
const outfit = byKey("outfit")
const drama = byKey("drama")

describe("模板注册表", () => {
  it("key 唯一,且每条都有 label/说明/system/提示词/截断秒数", () => {
    const keys = SCRIPT_TEMPLATES.map((t) => t.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const t of SCRIPT_TEMPLATES) {
      expect(t.label.length).toBeGreaterThan(0)
      expect(t.description.length).toBeGreaterThan(0)
      expect(t.system.length).toBeGreaterThan(100)
      expect(t.prompt.length).toBeGreaterThan(100)
      expect(t.maxSeconds).toBeGreaterThan(0)
    }
  })

  it("缺省是**通用**而不是任何垂类——默认值一旦是垂类,它就会变成产品的隐含假设", () => {
    expect(DEFAULT_TEMPLATE_KEY).toBe("general")
    expect(findScriptTemplate(undefined).key).toBe("general")
    expect(findScriptTemplate("nope").key).toBe("general")
  })

  it("截断秒数跟着垂类走:带货短视频 15s,短剧要长得多", () => {
    expect(outfit.maxSeconds).toBe(15)
    expect(drama.maxSeconds).toBeGreaterThan(outfit.maxSeconds)
  })

  it("每条模板都守两条共同骨架:【】分块 + 末块【不确定】", () => {
    for (const t of SCRIPT_TEMPLATES) {
      expect(t.prompt).toContain("【不确定")
      expect(t.prompt).toMatch(/【[^】]+】/)
    }
  })

  it("每条模板都要求小数时间戳(这是踩过的坑,不能有模板漏掉)", () => {
    for (const t of SCRIPT_TEMPLATES) {
      expect(t.system).toContain("MM:SS.S")
      expect(t.system).toContain("不要四舍五入到整秒")
    }
  })

  it("下拉选项带说明,方便在节点上一眼看出该选哪个", () => {
    const opts = scriptTemplateOptions()
    expect(opts).toHaveLength(SCRIPT_TEMPLATES.length)
    expect(opts.every((o) => !!o.description)).toBe(true)
  })
})

describe("模板之间的铁律差异(不能硬凑成一份公共铁律)", () => {
  it("穿搭复刻禁止描述人物外观(会被参考图替换);短剧/通用不禁", () => {
    expect(outfit.system).toContain("禁止描述长相")
    expect(drama.system).not.toContain("禁止描述长相")
    expect(general.system).not.toContain("禁止描述长相")
  })

  it("短剧明说外观与表演是要学的东西,该写就写", () => {
    expect(drama.system).toContain("该写就写清")
  })

  it("只有穿搭复刻有服装时间线;短剧/通用没有", () => {
    expect(outfit.prompt).toContain("【服装时间线】")
    expect(drama.prompt).not.toContain("【服装时间线】")
    expect(general.prompt).not.toContain("【服装时间线】")
  })

  it("短剧拆的是叙事:钩子/节拍/反转/台词原文/可复用结构", () => {
    for (const part of ["【叙事结构】", "钩子", "反转", "收尾钩", "台词", "【可复用结构】"]) {
      expect(drama.prompt).toContain(part)
    }
  })

  it("短剧要求逐条抄台词原文,听不清就写听不清,不许编", () => {
    expect(drama.prompt).toContain("原文")
    expect(drama.prompt).toContain("听不清")
  })

  it("通用模板不带任何垂类词(穿搭/带货/短剧),否则默认值又长歪了", () => {
    for (const word of ["穿搭", "带货", "模特", "短剧"]) {
      expect(general.prompt).not.toContain(word)
      expect(general.system).not.toContain(word)
    }
  })
})

describe("电影 / PV动漫模板的术语必须各自成体系", () => {
  const film = byKey("film")
  const anime = byKey("anime")

  it("电影带影视特有的术语轴:场面调度 / 剪辑手法 / 景深 / 光比", () => {
    for (const term of ["场面调度", "匹配剪辑", "正反打", "浅景深", "光比", "声音先入"]) {
      expect(film.system).toContain(term)
    }
  })

  it("电影明说重点是「怎么拍的」,剧情只给一句,不许拿剧情充篇幅", () => {
    expect(film.prompt).toContain("剧情只用一句话")
    expect(film.system).toContain("不要复述剧情来充篇幅")
  })

  it("动漫点明「运镜是画出来的」,并禁止照搬实拍摄影的说法", () => {
    expect(anime.system).toContain("画出来的")
    expect(anime.system).toContain("不要照搬实拍摄影的说法")
  })

  it("动漫用的是演出术语(定格/速度线/冲击帧/中割),不是摄影术语", () => {
    for (const term of ["定格", "速度线", "集中线", "冲击帧", "中割", "口型"]) {
      expect(anime.system).toContain(term)
    }
  })

  it("PV 必查卡点与歌词排版——这是 PV 的骨架", () => {
    expect(anime.prompt).toContain("卡点")
    expect(anime.prompt).toContain("【文字与排版】")
  })

  it("两者都不带服装时间线(那是电商穿搭独有的)", () => {
    expect(film.prompt).not.toContain("【服装时间线】")
    expect(anime.prompt).not.toContain("【服装时间线】")
  })

  it("每条模板都以「可复用」块收尾——拆解的价值在能复用,不在描述得漂亮", () => {
    for (const t of [byKey("drama"), film, anime]) {
      expect(t.prompt).toMatch(/【可复用[^】]*】/)
    }
  })
})

describe("resolveScriptPrompt", () => {
  it("空 / 空白 / 未传 → 回落该模板的默认提示词", () => {
    for (const t of [general, outfit, drama]) {
      expect(resolveScriptPrompt(t, undefined)).toBe(t.prompt)
      expect(resolveScriptPrompt(t, "")).toBe(t.prompt)
      expect(resolveScriptPrompt(t, "  \n ")).toBe(t.prompt)
    }
  })

  it("用户改过就用他的(前后空白裁掉)", () => {
    expect(resolveScriptPrompt(outfit, "  只要分镜  ")).toBe("只要分镜")
  })
})
