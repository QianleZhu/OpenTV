// 工作流配音走项目 AI 网关，并把供应商结果转为可持久访问的音频。
import "server-only"
import { readFile, rm } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { voiceOptions } from "@/lib/ai/voice-registry"
import { downloadToTemp, readAudioDuration, runFfmpeg } from "@/lib/media/keyframes/ffmpeg"
import { storageKeys } from "@/lib/storage/keys"
import { uploadBuffer } from "@/lib/storage/upload"

// 同一段音频用于实测时长和转存，避免两次下载的结果产生时间差。
export async function synthesizeVoice(projectId: string, text: string, narrationVoice: string, slotSeconds?: number) {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("平台尚未配置 AI 服务")
  const task = await gateway.createSpeechTask({
    prompt: text,
    voice: voiceOptions().find((option) => option.value === narrationVoice)?.label,
    format: "mp3",
  })
  const [url] = await gateway.pollTask(task, { timeoutMs: 180_000 })
  if (!url) throw new Error("配音任务未返回音频")
  return persistAudio(projectId, url, "voice", slotSeconds)
}

// 同一任务的多个版本分别转存，保留可试听的成功结果。
export async function synthesizeMusic(projectId: string, style: string, seconds: number) {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("平台尚未配置 AI 服务")
  const task = await gateway.createMusicTask(style, seconds)
  const urls = await gateway.pollTask(task, { timeoutMs: 600_000 })
  const results = await Promise.allSettled(urls.map((url) => persistAudio(projectId, url, "music")))
  const tracks = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])
  if (!tracks.length) throw new Error("未取得可播放的背景音乐")
  return tracks
}

// 以实际音频长度限制时间轴取用范围。
async function persistAudio(projectId: string, url: string, kind: "music" | "voice", slotSeconds?: number) {
  const source = await downloadToTemp(url)
  const fitted = source.path + ".mp3"
  try {
    const durationSec = await readAudioDuration(source.path)
    // 保持音高，短句补静音；过长的台词交给用户延长字幕。
    if (slotSeconds) {
      const speed = Math.max(1, durationSec / slotSeconds)
      if (speed > 2) throw new Error("台词超过字幕时长两倍，请延长字幕后再配音")
      await runFfmpeg(["-i", source.path, "-af", "atempo=" + speed + ",apad", "-t", String(slotSeconds), fitted])
    }
    const audioUrl = await uploadBuffer(storageKeys.projectAsset(projectId, `${kind}/${randomUUID()}.mp3`),
      await readFile(slotSeconds ? fitted : source.path), { contentType: "audio/mpeg", acl: "public-read" })
    return { audioUrl, durationSec: slotSeconds ?? durationSec }
  } finally {
    if (slotSeconds) await rm(fitted, { force: true })
    await source.cleanup()
  }
}
