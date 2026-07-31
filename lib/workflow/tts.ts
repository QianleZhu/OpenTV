// 配音(TTS):一句旁白 → 一段音频 + **实测时长**。
//
// ## 为什么逐句合成,而不是整段
//
// 字幕要和配音对齐。Evolink 的 doubao-seed-audio **不返回时间戳**(文档里没有),
// 所以没法从一整段音频里切出每句的起止。逐句合成则每句时长天然精确 ——
// 编译器拿到 line.durationSec 就能把字幕排到正确位置,一帧不差。
//
// 这个做法的额外好处:不依赖任何供应商的时间戳能力,将来换 TTS 也照样能对齐。
// 代价是调用次数多(一分钟约 30 句),但每次都很短。
//
// 服务端专用。
import "server-only"

import { spawn } from "node:child_process"
import { writeFile, unlink } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { storageKeys } from "@/lib/storage/keys"

/// 单句最多试几次。和生图同理:失败多是瞬时限流。
const MAX_ATTEMPTS = 3
const RETRY_BACKOFF_MS = 1200

export interface SynthesizedLine {
  audioUrl: string
  durationSec: number
}

/// 合成一句旁白,返回长期可用的音频 URL + 实测时长(秒)。
export async function synthesizeLine(
  projectId: string,
  text: string,
  options: { speechRate?: number } = {},
): Promise<SynthesizedLine> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) {
    throw new Error("尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 Evolink API Key")
  }

  let lastError: unknown
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const taskId = await gateway.createSpeechTask({
        prompt: text,
        format: "mp3",
        ...(options.speechRate !== undefined ? { speechRate: options.speechRate } : {}),
        // ⚠️ 故意不传 voice,用供应商默认音色。
        // 两个原因:① 文档里音色是走 audio_references 的,而客户端传的是 voice,
        // 对不上;② lib/ai/voice-registry.ts 自己标注了「evolink 音色 ID 需校准」,
        // 那几个 zh_male_narrator 很可能是猜的。先用默认音色把链路跑通,
        // 等拿到真实音色列表再开放选择。
      })

      const [url] = await gateway.pollTask(taskId, { timeoutMs: 120_000 })
      if (!url) throw new Error("TTS 任务完成但没有返回音频")

      // 下载一次:既要量时长,也要转存 OSS —— 供应商 URL 会过期,而文档是持久化的
      const res = await fetch(url)
      if (!res.ok) throw new Error(`下载音频失败:HTTP ${res.status}`)
      const bytes = new Uint8Array(await res.arrayBuffer())

      const durationSec = await measureDurationSec(bytes)
      const audioUrl = await persistToOss(projectId, bytes)

      return { audioUrl, durationSec }
    } catch (error) {
      lastError = error
      console.warn(
        `[workflow/tts] 第 ${attempt}/${MAX_ATTEMPTS} 次合成失败:`,
        error instanceof Error ? error.message : error,
      )
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS * attempt))
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/// 用 ffmpeg 量音频时长。
///
/// 为什么不用 ffprobe:项目里没装 ffprobe-static,而 ffmpeg-static 已经有了
/// (关键帧抽取在用)。`ffmpeg -i <file>` 会把 `Duration: HH:MM:SS.ms` 打到 stderr,
/// 解析它即可 —— 不为量个时长再加一个原生依赖。
///
/// 始终 spawn 子进程,不把 ffmpeg 引进 Next 打包图(和 keyframes 同一条纪律)。
async function measureDurationSec(bytes: Uint8Array): Promise<number> {
  const ffmpegPath = (await import("ffmpeg-static")).default as unknown as string
  const tmp = path.join(os.tmpdir(), `tts-${crypto.randomUUID()}.mp3`)
  await writeFile(tmp, bytes)

  try {
    const stderr = await new Promise<string>((resolve, reject) => {
      // 没有输出文件时 ffmpeg 以非 0 退出,但 Duration 已经打出来了 —— 所以不看退出码
      const child = spawn(ffmpegPath, ["-i", tmp], { stdio: ["ignore", "ignore", "pipe"] })
      let buf = ""
      child.stderr.on("data", (d) => (buf += String(d)))
      child.on("error", reject)
      child.on("close", () => resolve(buf))
    })

    const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
    if (!m) throw new Error("ffmpeg 输出里没有 Duration")
    const [, hh, mm, ss] = m
    return Number(hh) * 3600 + Number(mm) * 60 + Number(ss)
  } finally {
    await unlink(tmp).catch(() => {})
  }
}

async function persistToOss(projectId: string, bytes: Uint8Array): Promise<string> {
  if (!process.env.OSS_BUCKET) {
    // 本地没配 OSS 时没有可播的长期地址。抛错而不是静默返回空 ——
    // 静默失败会变成「有时长但没声音」,那种问题最难查。
    throw new Error("未配置 OSS,配音无法持久化(请配置 OSS_BUCKET)")
  }
  const { uploadBuffer } = await import("@/lib/storage/upload")
  const key = storageKeys.projectAsset(projectId, `tts-${crypto.randomUUID()}.mp3`)
  return uploadBuffer(key, bytes, { contentType: "audio/mpeg", acl: "public-read" })
}
