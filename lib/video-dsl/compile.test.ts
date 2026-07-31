import { describe, expect, it } from "vitest"
import { compile, timelineSeconds } from "./compile"
import { defaultVideoDoc, videoDocSchema, type VideoDoc } from "./schema"

/// 造一份只关心时长/转场的文档,别的字段走 schema 默认值。
function doc(scenes: Array<Partial<VideoDoc["scenes"][number]>>): VideoDoc {
  return videoDocSchema.parse({
    scenes: scenes.map((s, i) => ({ id: s.id ?? `s${i}`, kind: "image", ...s })),
  })
}

describe("compile", () => {
  it("段落首尾相接,不留空隙也不重叠", () => {
    const t = compile(doc([{ durationSec: 2 }, { durationSec: 3 }, { durationSec: 1 }]), { fps: 30 })

    expect(t.scenes.map((s) => [s.fromFrame, s.durationInFrames])).toEqual([
      [0, 60],
      [60, 90],
      [150, 30],
    ])
    expect(t.durationInFrames).toBe(180)
    expect(timelineSeconds(t)).toBe(6)
  })

  it("帧率只影响帧数,不影响秒数", () => {
    const d = doc([{ durationSec: 2 }, { durationSec: 2 }])
    expect(compile(d, { fps: 30 }).durationInFrames).toBe(120)
    expect(compile(d, { fps: 60 }).durationInFrames).toBe(240)
    expect(timelineSeconds(compile(d, { fps: 30 }))).toBe(4)
    expect(timelineSeconds(compile(d, { fps: 60 }))).toBe(4)
  })

  it("画幅决定分辨率", () => {
    expect(compile(videoDocSchema.parse({ aspect: "9:16" }))).toMatchObject({ width: 1080, height: 1920 })
    expect(compile(videoDocSchema.parse({ aspect: "16:9" }))).toMatchObject({ width: 1920, height: 1080 })
    expect(compile(videoDocSchema.parse({ aspect: "1:1" }))).toMatchObject({ width: 1080, height: 1080 })
  })

  describe("配音时长优先于 DSL 的 durationSec", () => {
    it("有实测音频时长时以音频为准,并留出尾部呼吸", () => {
      const t = compile(doc([{ id: "a", durationSec: 2, narration: "念一句比较长的话" }]), {
        fps: 30,
        narrationDurations: { a: 5 },
      })
      // 5s 音频 + 0.35s 尾部留白 = 5.35s → 161 帧(而不是 durationSec 说的 60 帧)
      expect(t.scenes[0].durationInFrames).toBe(161)
    })

    it("画面绝不能短于配音——否则话会被切断", () => {
      const audioSec = 7
      const t = compile(doc([{ id: "a", durationSec: 1, narration: "x" }]), {
        fps: 30,
        narrationDurations: { a: audioSec },
      })
      expect(t.scenes[0].durationInFrames).toBeGreaterThanOrEqual(audioSec * 30)
    })

    it("没有实测时长时回落到 durationSec", () => {
      const t = compile(doc([{ id: "a", durationSec: 2, narration: "还没跑 TTS" }]), { fps: 30 })
      expect(t.scenes[0].durationInFrames).toBe(60)
    })

    it("音频时长为 0(TTS 失败)时不采信,回落到 durationSec", () => {
      const t = compile(doc([{ id: "a", durationSec: 2 }]), { fps: 30, narrationDurations: { a: 0 } })
      expect(t.scenes[0].durationInFrames).toBe(60)
    })
  })

  describe("转场", () => {
    it("第一段不做入场转场", () => {
      const t = compile(doc([{ transition: "fade" }, { transition: "fade" }]), { fps: 30 })
      expect(t.scenes[0].transitionInFrames).toBe(0)
      expect(t.scenes[1].transitionInFrames).toBe(12) // 0.4s × 30
    })

    it("cut 就是 0 帧", () => {
      const t = compile(doc([{}, { transition: "cut" }]), { fps: 30 })
      expect(t.scenes[1].transitionInFrames).toBe(0)
    })

    it("转场不会让整片变长(它吃的是本段开头,不是额外时间)", () => {
      const withFade = compile(doc([{ durationSec: 2 }, { durationSec: 2, transition: "fade" }]))
      const withCut = compile(doc([{ durationSec: 2 }, { durationSec: 2, transition: "cut" }]))
      expect(withFade.durationInFrames).toBe(withCut.durationInFrames)
    })

    it("转场不会超过本段自身长度", () => {
      // 0.1s 的段落配 0.4s 的转场:转场必须被夹到段长以内
      const t = compile(doc([{ durationSec: 2 }, { durationSec: 0.1, transition: "fade" }]), { fps: 30 })
      const s = t.scenes[1]
      expect(s.transitionInFrames).toBeLessThanOrEqual(s.durationInFrames)
    })
  })

  describe("边界", () => {
    it("空文档也给出合法时间轴(Remotion 不接受 0 帧)", () => {
      const t = compile(videoDocSchema.parse({ scenes: [] }))
      expect(t.scenes).toEqual([])
      expect(t.durationInFrames).toBeGreaterThanOrEqual(1)
    })

    it("极短段落至少 1 帧", () => {
      const t = compile(doc([{ durationSec: 0.001 }]), { fps: 30 })
      expect(t.scenes[0].durationInFrames).toBeGreaterThanOrEqual(1)
    })

    it("稳定 id 原样透传——预览选中与将来的人工 override 都靠它对号", () => {
      const t = compile(doc([{ id: "keep-me" }]))
      expect(t.scenes[0].id).toBe("keep-me")
    })

    it("编译是纯函数:同输入同输出", () => {
      const d = defaultVideoDoc()
      expect(compile(d)).toEqual(compile(d))
    })
  })
})
