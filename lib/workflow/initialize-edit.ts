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
      const subtitleId = "subtitle-" + key
      // 编译时已按实测人声时长排定区间，未配音台词保留为可编辑草稿。
      if (line.audioUrl) voice.push({
        ...range,
        id: `voice-${key}`,
        kind: "audio",
        subtitleId,
        asset: { url: line.audioUrl, name: line.text || "旁白" },
        sourceInFrame: 0,
        sourceFrames: line.durationInFrames,
        volume: 1,
        muted: false,
      })
      subtitles.push({ id: subtitleId, kind: "subtitle", text: line.text, ...range })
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
