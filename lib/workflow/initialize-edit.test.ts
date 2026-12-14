// 用实际 DSL 编译结果核对剪辑稿铺轨。
import { describe, expect, it } from "vitest"
import { compile } from "@/lib/video-dsl/compile"
import { parseVideoDoc } from "@/lib/video-dsl/schema"
import { editDocSchema, editDuration } from "./edit-schema"
import { initializeEdit } from "./initialize-edit"

describe("初稿铺轨", () => {
  it("继承画幅、片头、淡入、字幕位置及已配音台词", () => {
    const doc = parseVideoDoc({
      version: 2,
      scenes: [
        { id: "hook", kind: "hook", headline: "开场", durationSec: 2.5 },
        { id: "story", kind: "story", lines: [{ id: "line", text: "旁白", audioUrl: "https://example.com/a.mp3", durationSec: 2 }] },
      ],
    })!
    const settings = { aspect: "9:16", style: "news" } as const
    const original = compile(doc, settings)
    const edit = editDocSchema.parse(initializeEdit(doc, settings))
    const [picture, subtitle, voice, music] = edit.tracks

    expect(edit).toMatchObject(settings)
    expect(editDuration(edit)).toBe(original.durationInFrames)
    expect(picture.clips[0]).toMatchObject({ scene: { headline: "开场", offset: 0 } })
    expect(picture.clips[1]).toMatchObject({ startFrame: 75, scene: { transitionInFrames: 12 } })
    expect(picture.clips[1]).not.toHaveProperty("asset")
    expect(subtitle.clips[0]).toMatchObject({ originId: "line", startFrame: 75, durationInFrames: original.scenes[1].lines[0].durationInFrames })
    expect(voice.clips[0]).toMatchObject({ subtitleId: subtitle.clips[0].id, originId: "line", startFrame: 75, durationInFrames: 60 })
    expect(music.clips).toHaveLength(0)
  })
})
