// 剪辑稿以成片帧为单位，所有轨道使用左闭右开的片段区间。
import { z } from "zod"
import { aspectSchema, stylePackSchema } from "@/lib/video-dsl/schema"

export const EDIT_FPS = 30

const frame = z.int().nonnegative()
const duration = z.int().positive()
const id = z.string().min(1)
const asset = z.object({ url: z.string().min(1), name: z.string().min(1) })
const base = {
  id,
  startFrame: frame,
  durationInFrames: duration,
  originId: id.optional(),
}
const transform = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
})
const sound = {
  asset,
  sourceInFrame: frame,
  sourceFrames: duration,
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
}
const visual = { fit: z.enum(["contain", "cover"]).optional(), transform: transform.optional() }

export const visualClipSchema = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    ...visual,
    kind: z.literal("image"),
    asset: asset.optional(),
    scene: z.object({
      kind: z.enum(["hook", "story"]),
      headline: z.string(),
      durationInFrames: duration,
      transitionInFrames: frame,
      offset: frame,
    }).optional(),
  }),
  z.object({ ...base, ...sound, ...visual, kind: z.literal("video") }),
])
export const subtitleClipSchema = z.object({ ...base, kind: z.literal("subtitle"), text: z.string() })
export const audioClipSchema = z.object({ ...base, ...sound, videoId: id.optional(), subtitleId: id.nullish(), kind: z.literal("audio") })

const track = z.discriminatedUnion("kind", [
  z.object({ id, kind: z.literal("visual"), name: id, clips: z.array(visualClipSchema) }),
  z.object({ id, kind: z.literal("subtitle"), name: id, clips: z.array(subtitleClipSchema) }),
  z.object({ id, kind: z.enum(["voice", "music"]), name: id, clips: z.array(audioClipSchema) }),
])

export type EditTrack = z.infer<typeof track>
export type VisualClip = z.infer<typeof visualClipSchema>
export type AudioClip = z.infer<typeof audioClipSchema>
export type EditClip = EditTrack["clips"][number]

// 片段结束帧是下一段可以开始的第一帧。
export function clipEnd(clip: Pick<EditClip, "startFrame" | "durationInFrames">) {
  return clip.startFrame + clip.durationInFrames
}

export const editDocSchema = z.object({
  schemaVersion: z.literal(1),
  magneticTrackId: id.optional(),
  fps: z.literal(EDIT_FPS),
  aspect: aspectSchema,
  style: stylePackSchema,
  tracks: z.array(track),
}).superRefine((doc, ctx) => {
  const ids = new Set<string>()
  doc.tracks.forEach((row, index) => {
    const path = ["tracks", index]
    if (ids.has(row.id)) ctx.addIssue({ code: "custom", path, message: "轨道 ID 重复" })
    ids.add(row.id)
    let end = 0
    // 保存时检查同轨重叠；轨道内部的数组顺序不影响画面遮挡。
    for (const clip of [...row.clips].sort((a, b) => a.startFrame - b.startFrame)) {
      if (ids.has(clip.id) || clip.startFrame < end || !Number.isSafeInteger(clipEnd(clip))) {
        ctx.addIssue({ code: "custom", path, message: "片段重复、重叠或超出成片帧范围" })
      }
      ids.add(clip.id)
      end = clipEnd(clip)
      if ("sourceFrames" in clip && clip.sourceInFrame + clip.durationInFrames > clip.sourceFrames) {
        ctx.addIssue({ code: "custom", path, message: "片段超出源素材范围" })
      }
    }
  })
})

export type EditDoc = z.infer<typeof editDocSchema>

// 空剪辑保留一帧供播放器显示黑场。
export function editDuration(doc: EditDoc) {
  return doc.tracks.reduce((latest, row) => row.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), latest), 1)
}
