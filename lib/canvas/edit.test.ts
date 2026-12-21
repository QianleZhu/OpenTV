import { expect, it } from "vitest"
import { assemble } from "./edit"
import { editDocSchema, editDuration } from "@/lib/workflow/edit-schema"
import {
  deleteClips,
  findClip,
  originalAudio,
  reorderMainClip,
  replaceVideoSource,
  separateAudio,
  splitClips,
  trimClip,
  updateClip,
} from "@/lib/workflow/edit-commands"

// 使用实测帧数而非供应商计划时长铺轨。
it("三镜 19 秒，裁掉第二镜开头 2 秒后第三镜从 11 秒开始", () => {
  const doc = assemble([5, 8, 6].map((s, i) => ({
    name: String(i), url: "video" + i, originId: String(i), frames: s * 30, aspect: "16:9",
  })))
  expect(editDuration(doc)).toBe(570)
  const [, second, third] = doc.tracks[0].clips
  const audio = separateAudio(doc, second.id, "audio")
  const trimmed = editDocSchema.parse(trimClip(audio, second.id, "start", 210))
  expect(editDuration(trimmed)).toBe(510)
  expect(findClip(trimmed, third.id)?.clip.startFrame).toBe(330)
  expect(findClip(trimmed, second.id)?.clip).toMatchObject({ muted: true, sourceInFrame: 60, startFrame: 150 })
  const sound = originalAudio(trimmed, second.id)!
  expect(sound).toMatchObject({ sourceInFrame: 60, durationInFrames: 180, startFrame: 150 })
  expect(separateAudio(trimmed, second.id, "other")).toBe(trimmed)
  const split = splitClips(trimmed, new Set([second.id]), 240)
  expect(originalAudio(split, split.tracks[0].clips[2].id)).toMatchObject({ startFrame: 240, sourceInFrame: 150 })
  const unlocked = updateClip(trimmed, sound.id, clip => ({ ...clip, videoId: undefined }))
  const deleted = deleteClips(unlocked, new Set([sound.id]))
  expect(findClip(deleted, second.id)?.clip).toMatchObject({ muted: true })
  expect(editDuration(doc)).toBe(570)
})

it("主轨重排同步移动关联原声，镜头替换支持保留或同步替换原声并在新素材偏短时收窄范围", () => {
  const doc = assemble([5, 8, 6].map((s, i) => ({
    name: "镜" + (i + 1), url: "video" + i, originId: "shot-" + i, frames: s * 30, aspect: "16:9",
  })), "cover", "9:16")
  expect(doc.aspect).toBe("9:16")
  const [first, second, third] = doc.tracks[0].clips
  const withAudio = separateAudio(doc, second.id, "old-audio")

  // 第二镜前移到第一位：时间变为 0..240，原第一镜变为 240..390，关联原声同步回到 0
  const reordered = editDocSchema.parse(reorderMainClip(withAudio, second.id, -1))
  expect(findClip(reordered, second.id)?.clip.startFrame).toBe(0)
  expect(findClip(reordered, first.id)?.clip.startFrame).toBe(240)
  expect(originalAudio(reordered, second.id)?.startFrame).toBe(0)

  // 用更短的 4 秒新版替换第二镜（原 8 秒），保留已分离原声 → 主轨合拢，原声 URL 保持旧版
  const kept = editDocSchema.parse(replaceVideoSource(withAudio, second.id, "video1-v2", 120, "镜2新版", "keep"))
  expect(findClip(kept, second.id)?.clip).toMatchObject({
    asset: { url: "video1-v2", name: "镜2新版" },
    durationInFrames: 120,
    sourceFrames: 120,
  })
  expect(findClip(kept, third.id)?.clip.startFrame).toBe(270)
  expect(originalAudio(kept, second.id)).toMatchObject({
    asset: { url: "old-audio" },
    durationInFrames: 120,
  })

  // 选择同步替换原声 → 关联原声同步换成新版音轨
  const synced = editDocSchema.parse(replaceVideoSource(withAudio, second.id, "video1-v2", 240, "镜2新版", "replace", "new-audio"))
  expect(originalAudio(synced, second.id)).toMatchObject({
    asset: { url: "new-audio" },
    durationInFrames: 240,
  })
})
