// 视频 → 音频轨提取。服务端专用(spawn ffmpeg,不进 Next 打包图)。
//
// 用途:把参考视频的原声/BGM 抽出来,当成音频节点接到 AI 视频节点上,
// 生成时作为 audio_urls 下发,让模型「照着这段音乐的节奏和情绪」出片
// (Seedance 的用法是提示词里写「背景BGM参考 @audio1」)。
//
// 为什么转 mp3 而不是 -c copy 直接拷:源视频的音轨常是 AAC-in-MP4,
// 裸拷出来是 .aac/.m4a,浏览器 <audio> 与模型侧的兼容性都不如 mp3。
// 转码代价可以忽略(15 秒音频,毫秒级)。
//
// 时长上限 15 秒是硬约束不是偏好:Seedance 的音频输入限「单条 ≤15MB、总时长 ≤15s」,
// 超了整个请求会被拒。这也和视频侧的 15s 截断是同一个约定。

import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { runFfmpeg } from "./keyframes/ffmpeg"

/// 与视频侧同一个 15s 约定
export const AUDIO_MAX_SECONDS = 15

export type ExtractedAudio = {
  buffer: Buffer
  /// 实际截取的秒数上限(source 更短时实际更短)
  seconds: number
}

/// 抽取视频的音轨为 mp3(只取开头 seconds 秒)。视频没有音轨时抛错。
export async function extractAudio(
  videoPath: string,
  options: { seconds?: number } = {},
): Promise<ExtractedAudio> {
  const seconds = options.seconds ?? AUDIO_MAX_SECONDS
  const dir = await mkdtemp(path.join(tmpdir(), "audio-"))
  const out = path.join(dir, "audio.mp3")
  try {
    try {
      await runFfmpeg([
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", videoPath,
        "-t", String(seconds),
        "-vn", // 丢掉画面
        "-ac", "2",
        "-ar", "44100",
        "-b:a", "192k",
        out,
      ])
    } catch (e) {
      // 视频没有音频流时,ffmpeg 是**直接非零退出**(Output file does not contain any stream),
      // 不是产出一个空文件——实测确认过。不翻译的话用户会在 toast 里看到一串 ffmpeg 原文。
      const raw = e instanceof Error ? e.message : String(e)
      if (/does not contain any stream|Output file is empty/i.test(raw)) {
        throw new Error("这段视频里没有音轨,提取不出音频")
      }
      throw e
    }
    const buffer = await readFile(out)
    // 兜底:有些视频带一条静音/空音轨,ffmpeg 会成功但产出极小的文件——
    // 那种音频节点接上去也没意义,当作失败,别让人以为是自己耳朵的问题
    if (buffer.byteLength < 1024) {
      throw new Error("这段视频的音轨是空的(静音),没有可用的音频")
    }
    return { buffer, seconds }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
