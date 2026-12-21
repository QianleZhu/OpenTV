import { uid } from "@/lib/uid"
import { EDIT_FPS, type EditDoc, type VisualClip } from "@/lib/workflow/edit-schema"

export type Source = { name: string; url?: string; originId: string }
export type Measured = Source & { url: string; frames: number; aspect: EditDoc["aspect"] }

// 按真实媒体帧数铺轨，缺镜由用户在调用前确认跳过；支持显式指定输出画幅和画面适配方式。
export function assemble(
  sources: Measured[],
  fit: "contain" | "cover" = "contain",
  aspect?: EditDoc["aspect"],
): EditDoc {
  if (!sources.length) throw new Error("没有可用视频")
  let startFrame = 0
  const clips = sources.map(({ name, url, originId, frames }): VisualClip => {
    const clip = { id: uid(), originId, startFrame, durationInFrames: frames,
      asset: { name, url }, sourceInFrame: 0, sourceFrames: frames, volume: 1, muted: false, fit }
    startFrame += frames
    return { ...clip, kind: "video" }
  })
  return { schemaVersion: 1, magneticTrackId: "main", fps: EDIT_FPS, style: "minimal", aspect: aspect ?? sources[0].aspect, tracks: [
    { id: "main", name: "主画面", kind: "visual", clips },
    { id: "subtitles", name: "字幕", kind: "subtitle", clips: [] },
    { id: "voice", name: "配音", kind: "voice", clips: [] },
    { id: "music", name: "配乐", kind: "music", clips: [] },
  ] }
}
