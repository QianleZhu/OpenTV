// 音频提取的真 ffmpeg 集成测试:自己造带音轨/无音轨的测试视频,验证两条分支。
// 显式运行:RUN_AUDIO_IT=1 npm test -- audio.integration
// 不调模型、不花钱;跑一遍约 2 秒。
//
// 「无音轨」那条分支是这个测试存在的主要理由:ffmpeg 对没有音频流的输入是直接非零退出,
// 不是产出一个小文件。如果只靠字节数兜底,用户会看到一段 ffmpeg 原文而不是人话。

import { spawn } from "node:child_process"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import ffmpegStaticPath from "ffmpeg-static"
import { extractAudio } from "./audio"

const enabled = process.env.RUN_AUDIO_IT === "1"

/// 造测试视频。withAudio=true 时混一条 440Hz 正弦音轨
async function makeVideo(dir: string, name: string, withAudio: boolean): Promise<string> {
  const out = path.join(dir, `${name}.mp4`)
  const args = [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc=duration=20:size=320x240:rate=25",
    ...(withAudio ? ["-f", "lavfi", "-i", "sine=frequency=440:duration=20"] : []),
    "-pix_fmt", "yuv420p",
    ...(withAudio ? ["-shortest"] : []),
    out,
  ]
  await new Promise<void>((resolve, reject) => {
    const child = spawn(String(ffmpegStaticPath), args)
    let stderr = ""
    child.stderr.on("data", (d) => (stderr += String(d)))
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`造样片失败 ${code}: ${stderr}`))))
  })
  return out
}

describe.skipIf(!enabled)("音频提取 · 真 ffmpeg(需 RUN_AUDIO_IT=1)", () => {
  it("有音轨:抽出 mp3,且只取前 15 秒", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "audio-it-"))
    const video = await makeVideo(dir, "with-audio", true)

    const audio = await extractAudio(video, { seconds: 15 })
    expect(audio.seconds).toBe(15)
    // 192kbps × 15s ≈ 360KB;给个宽松区间,主要确认「不是空文件、也不是整条 20 秒」
    expect(audio.buffer.byteLength).toBeGreaterThan(100_000)
    expect(audio.buffer.byteLength).toBeLessThan(600_000)
    // mp3 魔数:ID3 标签或帧同步字 0xFFEx
    const head = audio.buffer.subarray(0, 3).toString("latin1")
    const isMp3 = head === "ID3" || (audio.buffer[0] === 0xff && (audio.buffer[1] & 0xe0) === 0xe0)
    expect(isMp3).toBe(true)
  }, 120_000)

  it("无音轨:给出人话错误,而不是把 ffmpeg 原文抛给用户", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "audio-it-"))
    const video = await makeVideo(dir, "no-audio", false)

    await expect(extractAudio(video)).rejects.toThrow("没有音轨")
  }, 120_000)
})
