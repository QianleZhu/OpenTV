import { describe, expect, it } from "vitest"
import { compile, estimateLineSeconds, timelineLineCount, timelineSeconds } from "./compile"
import {
  defaultVideoDoc,
  parseVideoDoc,
  videoDocSchema,
  type VideoDoc,
} from "./schema"

/// 造一份只关心时长/字幕的文档,别的字段走 schema 默认值。
function doc(scenes: Array<Partial<VideoDoc["scenes"][number]>>): VideoDoc {
  return videoDocSchema.parse({
    scenes: scenes.map((s, i) => ({ id: s.id ?? `s${i}`, kind: "story", ...s })),
  })
}

/// 造字幕行。给了 durationSec 就是「TTS 已跑完」,否则走估算。
function lines(...items: Array<[string, number?]>) {
  return items.map(([text, durationSec], i) => ({
    id: `l${i}`,
    text,
    ...(durationSec !== undefined ? { durationSec } : {}),
  }))
}

describe("compile", () => {
  it("幕首尾相接,不留空隙也不重叠", () => {
    const t = compile(
      doc([
        { lines: lines(["a", 2], ["b", 1]) },
        { lines: lines(["c", 3]) },
      ]),
      { fps: 30 },
    )
    // 每句额外加 0.28s 呼吸:2.28→68 帧, 1.28→38 帧, 3.28→98 帧
    expect(t.scenes[0].fromFrame).toBe(0)
    expect(t.scenes[0].durationInFrames).toBe(68 + 38)
    expect(t.scenes[1].fromFrame).toBe(106)
    expect(t.durationInFrames).toBe(106 + 98)
  })

  it("幕长 = 本幕各句之和(不用手填时长)", () => {
    const t = compile(doc([{ lines: lines(["a", 1], ["b", 1], ["c", 1]) }]), { fps: 30 })
    const s = t.scenes[0]
    expect(s.durationInFrames).toBe(s.lines.reduce((n, l) => n + l.durationInFrames, 0))
  })

  it("字幕帧号是整片绝对帧,渲染时不用再换算", () => {
    const t = compile(
      doc([{ lines: lines(["a", 1]) }, { lines: lines(["b", 1], ["c", 1]) }]),
      { fps: 30 },
    )
    expect(t.scenes[0].lines[0].fromFrame).toBe(0)
    // 第二幕第一句应当接在第一幕之后,而不是从 0 重新开始
    expect(t.scenes[1].lines[0].fromFrame).toBe(t.scenes[1].fromFrame)
    expect(t.scenes[1].lines[1].fromFrame).toBeGreaterThan(t.scenes[1].lines[0].fromFrame)
  })

  describe("时长来源", () => {
    it("TTS 实测时长优先于估算", () => {
      const measured = compile(doc([{ lines: lines(["短句", 9]) }]), { fps: 30 })
      const estimated = compile(doc([{ lines: lines(["短句"]) }]), { fps: 30 })
      expect(measured.scenes[0].durationInFrames).toBeGreaterThan(
        estimated.scenes[0].durationInFrames,
      )
    })

    it("画面绝不能短于配音——否则话会被切断", () => {
      const audioSec = 7
      const t = compile(doc([{ lines: lines(["很长的一句", audioSec]) }]), { fps: 30 })
      expect(t.scenes[0].durationInFrames).toBeGreaterThanOrEqual(audioSec * 30)
    })

    it("没有配音时按字数估算,长句比短句长", () => {
      expect(estimateLineSeconds("这是一句相当长的旁白文案用来测试估算")).toBeGreaterThan(
        estimateLineSeconds("短"),
      )
    })

    it("再短的句子也留够看清的时间", () => {
      expect(estimateLineSeconds("好")).toBeGreaterThanOrEqual(0.9)
    })

    it("没有字幕的幕(hook)用 durationSec 兜底", () => {
      const t = compile(doc([{ kind: "hook", headline: "钩子", durationSec: 2.5 }]), { fps: 30 })
      expect(t.scenes[0].durationInFrames).toBe(75)
    })
  })

  describe("转场", () => {
    it("第一幕不做入场转场", () => {
      const t = compile(
        doc([{ lines: lines(["a", 2]), transition: "fade" }, { lines: lines(["b", 2]), transition: "fade" }]),
        { fps: 30 },
      )
      expect(t.scenes[0].transitionInFrames).toBe(0)
      expect(t.scenes[1].transitionInFrames).toBe(12) // 0.4s × 30
    })

    it("cut 就是 0 帧", () => {
      const t = compile(doc([{ lines: lines(["a", 2]) }, { lines: lines(["b", 2]), transition: "cut" }]))
      expect(t.scenes[1].transitionInFrames).toBe(0)
    })

    it("转场不会让整片变长(它吃的是本幕开头)", () => {
      const fade = compile(doc([{ lines: lines(["a", 2]) }, { lines: lines(["b", 2]), transition: "fade" }]))
      const cut = compile(doc([{ lines: lines(["a", 2]) }, { lines: lines(["b", 2]), transition: "cut" }]))
      expect(fade.durationInFrames).toBe(cut.durationInFrames)
    })
  })

  describe("边界", () => {
    it("空文档也给出合法时间轴(Remotion 不接受 0 帧)", () => {
      const t = compile(videoDocSchema.parse({ scenes: [] }))
      expect(t.scenes).toEqual([])
      expect(t.durationInFrames).toBeGreaterThanOrEqual(1)
    })

    it("画幅决定分辨率", () => {
      expect(compile(videoDocSchema.parse({ aspect: "16:9" }))).toMatchObject({ width: 1920, height: 1080 })
      expect(compile(videoDocSchema.parse({ aspect: "9:16" }))).toMatchObject({ width: 1080, height: 1920 })
    })

    it("稳定 id 原样透传——预览选中与将来的人工 override 都靠它对号", () => {
      const t = compile(doc([{ id: "keep-me", lines: lines(["x", 1]) }]))
      expect(t.scenes[0].id).toBe("keep-me")
      expect(t.scenes[0].lines[0].id).toBe("l0")
    })

    it("编译是纯函数:同输入同输出", () => {
      const d = defaultVideoDoc()
      expect(compile(d)).toEqual(compile(d))
    })

    it("统计口径", () => {
      const t = compile(doc([{ lines: lines(["a", 1], ["b", 1]) }, { lines: lines(["c", 1]) }]), { fps: 30 })
      expect(timelineLineCount(t)).toBe(3)
      // 每句 1s + 0.28s 呼吸 = 1.28s → 38.4 帧,**逐句取整**到 38 帧。
      // 所以总长是 114 帧 = 3.8s,而不是 3×1.28=3.84s —— 帧是整数,秒是算出来的。
      expect(t.durationInFrames).toBe(114)
      expect(timelineSeconds(t)).toBeCloseTo(3.8, 5)
    })

    it("所有帧号都是整数(Remotion 不接受小数帧)", () => {
      const t = compile(doc([{ lines: lines(["甲", 1.7], ["乙"]) }, { lines: lines(["丙", 2.3]) }]), {
        fps: 30,
      })
      for (const s of t.scenes) {
        expect(Number.isInteger(s.fromFrame)).toBe(true)
        expect(Number.isInteger(s.durationInFrames)).toBe(true)
        expect(Number.isInteger(s.transitionInFrames)).toBe(true)
        for (const l of s.lines) {
          expect(Number.isInteger(l.fromFrame)).toBe(true)
          expect(Number.isInteger(l.durationInFrames)).toBe(true)
        }
      }
      expect(Number.isInteger(t.durationInFrames)).toBe(true)
    })
  })
})

describe("parseVideoDoc 版本迁移", () => {
  it("v2 文档原样解析", () => {
    const d = defaultVideoDoc()
    expect(parseVideoDoc(d)).toEqual(d)
  })

  it("v1 老文档还能打开(这正是第一天就加 version 的意义)", () => {
    const v1 = {
      version: 1,
      title: "老片子",
      aspect: "9:16",
      style: "news",
      scenes: [
        { id: "s-a", kind: "cover", title: "标题", body: "副标题", durationSec: 3, transition: "fade" },
        {
          id: "s-b",
          kind: "image",
          title: "第一段",
          body: "正文",
          narration: "念这句",
          imageUrl: "https://x/y.png",
          durationSec: 4,
          transition: "fade",
        },
      ],
    }
    const doc = parseVideoDoc(v1)
    expect(doc).not.toBeNull()
    expect(doc!.version).toBe(2)
    expect(doc!.title).toBe("老片子")
    expect(doc!.style).toBe("news")
    // 首幕的 cover 变 hook,标题进 headline
    expect(doc!.scenes[0].kind).toBe("hook")
    expect(doc!.scenes[0].headline).toBe("标题")
    // 正文幕的 narration/title/body 合成字幕行,图保留
    expect(doc!.scenes[1].kind).toBe("story")
    expect(doc!.scenes[1].imageUrl).toBe("https://x/y.png")
    expect(doc!.scenes[1].lines.map((l) => l.text)).toEqual(["念这句", "第一段", "正文"])
    // 迁移出来的文档必须能直接编译,不能一编译就炸
    expect(() => compile(doc!)).not.toThrow()
  })

  it("彻底认不出的东西返回 null(由调用方回落默认文档,而不是 500)", () => {
    expect(parseVideoDoc(null)).toBeNull()
    expect(parseVideoDoc("字符串")).toBeNull()
    expect(parseVideoDoc([])).toBeNull()
    expect(parseVideoDoc({ version: 99, scenes: [] })).toBeNull()
  })

  // schema 每个字段都有默认值,所以「能 parse 成功」不等于「是一份文档」——
  // 不显式挡住,垃圾输入会被默认值填成空视频静默存进库。
  it("任意对象不能被默认值填成空文档", () => {
    expect(parseVideoDoc({ hello: "world" })).toBeNull()
    expect(parseVideoDoc({})).toBeNull()
  })

  it("但真的空片子(有 scenes: [])是合法的", () => {
    const doc = parseVideoDoc({ version: 2, scenes: [] })
    expect(doc).not.toBeNull()
    expect(doc!.scenes).toEqual([])
  })
})
