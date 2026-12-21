import { expect, it } from "vitest"
import { assemble } from "./edit"
import { editDocSchema, editDuration } from "@/lib/workflow/edit-schema"
import { deleteClips, findClip, originalAudio, separateAudio, splitClips, trimClip, updateClip } from "@/lib/workflow/edit-commands"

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
