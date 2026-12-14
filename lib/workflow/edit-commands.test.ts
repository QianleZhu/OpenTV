// 验证单轨边界与多轨成组剪辑的帧级行为。
import { expect, it } from "vitest"
import { applyGeneratedAudio, addVisualTrack, deleteClips, findClip, moveClips, splitClips, trimClip, updateClip } from "./edit-commands"
import { editDocSchema, type EditDoc } from "./edit-schema"

const media = { asset: { url: "https://example.test/clip", name: "素材" }, sourceFrames: 50, sourceInFrame: 5, volume: 1, muted: false }
const doc: EditDoc = {
  schemaVersion: 1, fps: 30, aspect: "16:9", style: "news",
  tracks: [
    { id: "picture", name: "画面", kind: "visual", clips: [
      { id: "film", kind: "video", startFrame: 10, durationInFrames: 20, ...media },
      { id: "next", kind: "image", startFrame: 40, durationInFrames: 10 },
    ] },
    { id: "voice", name: "人声", kind: "voice", clips: [{ id: "voice-1", kind: "audio", startFrame: 12, durationInFrames: 20, ...media }] },
    { id: "music", name: "配乐", kind: "music", clips: [{ id: "music-1", kind: "audio", startFrame: 0, durationInFrames: 40, ...media }] },
  ],
}

it("多选共享位移，撞到任意所选片段的邻居即停", () => {
  const moved = moveClips(doc, new Set(["film", "voice-1"]), 15)
  expect(findClip(moved, "film")?.clip.startFrame).toBe(20)
  expect(findClip(moved, "voice-1")?.clip.startFrame).toBe(22)
  const layered = addVisualTrack(doc)
  const overlay = layered.tracks[0].id
  expect(findClip(moveClips(layered, new Set(["film"]), 5, overlay), "film")?.track.id).toBe(overlay)
})

it("在同一帧分割已选画面和人声，右段承接源入点", () => {
  const [picture, voice, music] = splitClips(doc, new Set(["film", "voice-1"]), 18).tracks
  expect(picture.clips.at(-2)).toMatchObject({ startFrame: 18, sourceInFrame: 13, durationInFrames: 12 })
  expect(voice.clips[1]).toMatchObject({ startFrame: 18, sourceInFrame: 11, durationInFrames: 14 })
  expect(music.clips).toEqual(doc.tracks[2].clips)
})

it("左裁不能超出源素材，合缝只移动目标轨", () => {
  const trimmed = trimClip(doc, "film", "start", 0)
  expect(findClip(trimmed, "film")?.clip).toMatchObject({ startFrame: 5, sourceInFrame: 0 })
  const closed = deleteClips(doc, new Set(["film"]), true)
  expect(findClip(closed, "next")?.clip.startFrame).toBe(20)
  expect(closed.tracks[1].clips).toEqual(doc.tracks[1].clips)
  expect(editDocSchema.safeParse(closed).success).toBe(true)
})

// 生成版本不继承原素材的裁剪偏移。
it("配乐替换从零开始，保留音量与目标时长", () => {
  const audio = { ...media, kind: "audio" as const, id: "new", startFrame: 25, durationInFrames: 50 }
  const next = applyGeneratedAudio(doc, "music", audio, "music-1")
  expect(findClip(next, "music-1")?.clip).toMatchObject({ sourceInFrame: 0, startFrame: 0, durationInFrames: 40, volume: 1 })
  expect(applyGeneratedAudio(doc, "music", audio)).toBe(doc)
  const empty = deleteClips(doc, new Set(["music-1"]))
  expect(findClip(applyGeneratedAudio(empty, "music", audio), "new")?.clip).toMatchObject({ startFrame: 0, volume: 0.2, durationInFrames: 50 })
})

// 补配人声时不移动其他句子。
it("新旁白沿播放头插入，遇到已有台词时拒绝覆盖", () => {
  const audio = { ...media, kind: "audio" as const, id: "new", startFrame: 32, durationInFrames: 50 }
  expect(findClip(applyGeneratedAudio(doc, "voice", audio), "new")?.clip.startFrame).toBe(32)
  expect(applyGeneratedAudio(doc, "voice", { ...audio, startFrame: 31 })).toBe(doc)
})

// 手工新增的字幕没有初稿来源，重复配音仍应更新同一个片段。
it("字幕配音按字幕 ID 对齐并替换", () => {
  const line = { id: "line", kind: "subtitle" as const, startFrame: 40, durationInFrames: 50, text: "台词" }
  const input: EditDoc = { ...doc, tracks: [...doc.tracks, { kind: "subtitle", name: "字幕", id: "sub", clips: [line] }] }
  const audio = { ...media, kind: "audio" as const, id: "new", startFrame: 0, durationInFrames: 50 }
  const first = applyGeneratedAudio(input, "voice", audio, line.id)
  const second = applyGeneratedAudio(first, "voice", { ...audio, id: "again", asset: { ...media.asset, name: "新版" } }, line.id)
  expect(findClip(second, "new")?.clip).toMatchObject({ subtitleId: "line", startFrame: 40, durationInFrames: 50, asset: { name: "新版" } })
  expect(findClip(second, "again")).toBeUndefined()
  // 已解绑的人声即使和字幕具有同一初稿来源也不能被静默替换。
  const detached = updateClip(second, "new", (item) => ({ ...item, originId: "source", subtitleId: null }))
  const sameSource = updateClip(detached, "line", (item) => ({ ...item, originId: "source" }))
  expect(applyGeneratedAudio(sameSource, "voice", { ...audio, id: "third" }, line.id)).toBe(sameSource)
})

// 旁白生成与重配以真实时长为准，后续字幕与所属插画保持对齐。
it("自然人声创建关联字幕，重配顺延后句且不动配乐", () => {
  const input: EditDoc = { ...doc, tracks: [
    { kind: "visual", id: "picture", name: "画面", clips: [
      { id: "still", kind: "image", startFrame: 0, durationInFrames: 120,
        scene: { kind: "story", headline: "", offset: 0, durationInFrames: 120, transitionInFrames: 0 } },
    ] },
    { kind: "subtitle", id: "sub", name: "字幕", clips: [
      { kind: "subtitle", id: "later", text: "后句", startFrame: 95, durationInFrames: 20 },
    ] },
    ...doc.tracks.slice(1),
  ] }
  const audio = { ...media, kind: "audio" as const, id: "new", startFrame: 40, durationInFrames: 50 }
  const first = applyGeneratedAudio(input, "voice", audio, undefined, "原文")
  expect(findClip(first, "subtitle-new")?.clip).toMatchObject({ startFrame: 40, durationInFrames: 50, text: "原文" })
  const next = applyGeneratedAudio(first, "voice", { ...audio, sourceFrames: 70 }, "subtitle-new")
  expect(findClip(next, "subtitle-new")?.clip.durationInFrames).toBe(70)
  expect(findClip(next, "later")?.clip.startFrame).toBe(115)
  expect(findClip(next, "still")?.clip.durationInFrames).toBe(140)
  expect(findClip(next, "music-1")?.clip.startFrame).toBe(0)
})

// 关联字幕复用人声裁剪后的真实区间，分割后左右两组独立联动。
it("人声驱动移动、裁剪和分割，删除单独字幕保留配音", () => {
  const input: EditDoc = { ...doc, tracks: [...doc.tracks, { kind: "subtitle", id: "sub", name: "字幕", clips: [] }] }
  const audio = { ...media, kind: "audio" as const, id: "new", startFrame: 40, durationInFrames: 50 }
  const first = applyGeneratedAudio(input, "voice", audio, undefined, "台词")
  const moved = moveClips(first, new Set(["new"]), 10)
  expect(findClip(moved, "subtitle-new")?.clip.startFrame).toBe(50)
  const trimmed = trimClip(moved, "subtitle-new", "start", 55)
  expect(findClip(trimmed, "new")?.clip).toMatchObject({ sourceInFrame: 5, startFrame: 55, durationInFrames: 45 })
  const split = splitClips(trimmed, new Set(["new"]), 80)
  const right = split.tracks.find((row) => row.kind === "voice")?.clips.find((clip) => clip.startFrame === 80)
  if (right?.kind !== "audio" || !right.subtitleId) throw new Error("右侧未关联")
  expect(findClip(split, right.subtitleId)?.clip).toMatchObject({ kind: "subtitle", startFrame: 80, durationInFrames: 20 })
  expect(findClip(deleteClips(split, new Set([right.subtitleId])), right.id)?.clip).toMatchObject({ subtitleId: undefined })
  expect(editDocSchema.safeParse(split).success).toBe(true)
})
