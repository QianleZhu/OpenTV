// 把单集生成稿编译成与原预览对齐的多轨剪辑稿。
import { compile, type CompileSettings } from "@/lib/video-dsl/compile"
import type { VideoDoc } from "@/lib/video-dsl/schema"
import { EDIT_FPS, type AudioClip, type EditDoc, type EditClip, type VisualClip } from "./edit-schema"

// 首次铺轨保留幕内效果及来源 ID，后续可以定向替换同一幕或台词。
export function initializeEdit(doc: VideoDoc, settings: CompileSettings): EditDoc {
  const timeline = compile(doc, settings, { fps: EDIT_FPS })
  const images: VisualClip[] = []
  const subtitles: Extract<EditClip, { kind: "subtitle" }>[] = []
  const voice: AudioClip[] = []

  timeline.scenes.forEach((scene, sceneIndex) => {
    const name = scene.headline || `第 ${sceneIndex + 1} 幕`
    images.push({
      id: `picture-${sceneIndex}`,
      originId: scene.id,
      kind: "image",
      ...(scene.imageUrl ? { asset: { url: scene.imageUrl, name } } : {}),
      startFrame: scene.fromFrame,
      durationInFrames: scene.durationInFrames,
      scene: {
        kind: scene.kind,
        headline: scene.headline,
        durationInFrames: scene.durationInFrames,
        transitionInFrames: scene.transitionInFrames,
        offset: 0,
      },
    })
    scene.lines.forEach((line, lineIndex) => {
      const key = `${sceneIndex}-${lineIndex}`
      const range = { originId: line.id, startFrame: line.fromFrame, durationInFrames: line.durationInFrames }
      subtitles.push({ id: `subtitle-${key}`, kind: "subtitle", text: line.text, ...range })
      if (!line.audioUrl) return
      const seconds = doc.scenes[sceneIndex].lines[lineIndex].durationSec
      // 字幕包含句间留白。音频只占实际播出的时间，老稿缺实测值时沿用原预览窗口。
      const measuredFrames = seconds ? Math.max(1, Math.ceil(seconds * EDIT_FPS)) : line.durationInFrames
      voice.push({
        ...range,
        id: `voice-${key}`,
        kind: "audio",
        asset: { url: line.audioUrl, name: line.text || "旁白" },
        durationInFrames: Math.min(measuredFrames, line.durationInFrames),
        sourceInFrame: 0,
        sourceFrames: measuredFrames,
        volume: 1,
        muted: false,
      })
    })
  })

  return {
    schemaVersion: 1,
    fps: EDIT_FPS,
    ...settings,
    tracks: [
      { id: "picture", name: "主画面", kind: "visual", clips: images },
      { id: "subtitle", name: "字幕", kind: "subtitle", clips: subtitles },
      { id: "voice", name: "人声", kind: "voice", clips: voice },
      { id: "music", name: "背景音乐", kind: "music", clips: [] },
    ],
  }
}
