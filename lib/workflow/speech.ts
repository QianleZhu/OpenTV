// 工作流配音走项目 AI 网关，并把供应商结果转为可持久访问的音频。
import "server-only"
import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { resolveVoiceId } from "@/lib/ai/voice-registry"
import { downloadToTemp, readAudioDuration } from "@/lib/media/keyframes/ffmpeg"
import { storageKeys } from "@/lib/storage/keys"
import { uploadBuffer } from "@/lib/storage/upload"

// 同一段音频用于实测时长和转存，避免两次下载的结果产生时间差。
export async function synthesizeVoice(projectId: string, text: string, narrationVoice: string) {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("平台尚未配置 AI 服务")
  const task = await gateway.createSpeechTask({
    prompt: text,
    voice: narrationVoice ? resolveVoiceId(narrationVoice) : undefined,
    format: "mp3",
  })
  const [url] = await gateway.pollTask(task, { timeoutMs: 180_000 })
  if (!url) throw new Error("配音任务未返回音频")
  const source = await downloadToTemp(url)
  try {
    const durationSec = await readAudioDuration(source.path)
    const audioUrl = await uploadBuffer(storageKeys.projectAsset(projectId, `voice/${randomUUID()}.mp3`),
      await readFile(source.path), { contentType: "audio/mpeg", acl: "public-read" })
    return { audioUrl, durationSec }
  } finally {
    await source.cleanup()
  }
}
