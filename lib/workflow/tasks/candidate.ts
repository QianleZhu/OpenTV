// 候选素材在入队时固定输入，后台执行不再依赖用户当前选区。
import type { EditCandidate } from "../edit-candidate"
import { EDIT_FPS } from "../edit-schema"
import { synthesizeMusic, synthesizeVoice } from "../speech"
import { generateSceneImage } from "../image"

export type CandidateInput = {
  clipId?: string
  sourceUrl?: string
  image?: Parameters<typeof generateSceneImage>[1]
  audioTrack?: "voice" | "music"
  prompt: string
  voice?: string
  seconds?: number
  subtitleText?: string
}

// 返回可直接用于预览的全部候选，保留每份素材的实际可用时长。
export async function generateCandidate(projectId: string, input: CandidateInput) {
  const { clipId, image, audioTrack, prompt, voice, seconds, subtitleText, sourceUrl } = input
  if (image) {
    const url = await generateSceneImage(projectId, image)
    return { candidates: [{ clipId, sourceUrl, kind: "image", url, name: "候选画面" }] }
  }
  const versions = audioTrack === "music"
    ? await synthesizeMusic(projectId, prompt, seconds!)
    : [await synthesizeVoice(projectId, subtitleText ?? prompt, voice ?? "")]
  return { candidates: versions.map((version, index): EditCandidate => ({
    clipId, sourceUrl, audioTrack, kind: "audio", url: version.audioUrl,
    name: audioTrack === "music" ? "背景音乐 " + (index + 1) : "候选配音",
    spokenText: audioTrack === "voice" ? subtitleText ?? prompt : undefined,
    subtitleText, durationSec: version.durationSec, sourceFrames: Math.max(1, (audioTrack === "voice" ? Math.ceil : Math.floor)(version.durationSec * EDIT_FPS)),
  })) }
}
