// 配音逐句生成，以稳定的幕与台词 ID 交付部分成功结果。
import type { Line, Scene } from "@/lib/video-dsl/schema"

type Voice = Pick<Required<Line>, "audioUrl" | "durationSec">
export type VoiceLine = { sceneId: string; lineId: string } & Voice

// 用结果回填原句，保留原剧本与其他台词。
export function applyVoice(scenes: Scene[], voice: VoiceLine): Scene[] {
  return scenes.map((scene) => scene.id !== voice.sceneId ? scene : {
    ...scene,
    lines: scene.lines.map((line) => line.id !== voice.lineId ? line : {
      ...line, audioUrl: voice.audioUrl, durationSec: voice.durationSec,
    }),
  })
}

// 重试只补未完成的台词；已经有历史配音的句子可用定向替换重新生成。
export async function voiceLines(scenes: Scene[], options: {
  synthesize: (text: string) => Promise<Voice>
  onVoice: (voice: VoiceLine) => void
  onProgress: (message: string) => void
  onFailure: (message: string) => void
}) {
  const pending = scenes.flatMap((scene) => scene.lines.flatMap((line) => line.text.trim() && !line.audioUrl ? [{ scene, line }] : []))
  let result = scenes
  for (const [index, { scene, line }] of pending.entries()) {
    options.onProgress(`生成配音 ${index + 1} / ${pending.length}`)
    let speech: Voice
    try {
      speech = await options.synthesize(line.text)
    } catch (error) {
      options.onFailure(`「${line.text}」配音失败：${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    const voice = { ...speech, sceneId: scene.id, lineId: line.id }
    result = applyVoice(result, voice)
    options.onVoice(voice)
  }
  return result
}
