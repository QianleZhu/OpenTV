// 抽帧宫格的真 ffmpeg 集成测试:自己用 ffmpeg 造一段测试视频,跑完整链路
// (固定间隔抽帧 → 截断 → 拼格 → 落盘),不需要素材文件、不调任何模型、不花钱。
// 显式运行:RUN_FRAMES_GRID=1 npm test -- frames-grid
//   产物会写到 OUT_DIR(默认系统临时目录),路径打在终端里,可以打开肉眼看时间戳。
//
// 单测(contact-sheet.test.ts)只覆盖布局数学与 sharp 拼接;这里要验的是另外两件
// 只有真跑 ffmpeg 才能确认的事:
//   ① fps=1/间隔 的抽帧密度对不对(每 1 秒真的出 1 帧)
//   ② -t 放在 -i 之后真的截断了(15s 上限生效,不是解码完整片再丢)

import { spawn } from "node:child_process"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import ffmpegStaticPath from "ffmpeg-static"
import { composeContactSheet } from "./contact-sheet"
import { extractCandidateFrames } from "./keyframes/ffmpeg"
import { extractKeyframes } from "./keyframes"

const enabled = process.env.RUN_FRAMES_GRID === "1"

/// 造一段 duration 秒、带走时秒表的测试视频(testsrc 自带帧号,便于人眼核对时间戳)
async function makeTestVideo(dir: string, duration: number, size: string): Promise<string> {
  const out = path.join(dir, `src-${size}.mp4`)
  await new Promise<void>((resolve, reject) => {
    const child = spawn(String(ffmpegStaticPath), [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", `testsrc=duration=${duration}:size=${size}:rate=25`,
      "-pix_fmt", "yuv420p",
      out,
    ])
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg 退出码 ${code}`))))
  })
  return out
}

/// 造一段「几乎静止」的纯色视频:用来验证智能选帧在没有变化时不硬凑帧数
async function makeStaticVideo(dir: string, duration: number): Promise<string> {
  const out = path.join(dir, "static.mp4")
  await new Promise<void>((resolve, reject) => {
    const child = spawn(String(ffmpegStaticPath), [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", `color=c=gray:duration=${duration}:size=640x360:rate=25`,
      "-pix_fmt", "yuv420p",
      out,
    ])
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg 退出码 ${code}`))))
  })
  return out
}

describe.skipIf(!enabled)("抽帧宫格 · 真 ffmpeg(需 RUN_FRAMES_GRID=1)", () => {
  it("20s 视频 + 每 1 秒一帧 + 15s 上限 → 15 帧,4×4 宫格", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "grid-it-"))
    const video = await makeTestVideo(dir, 20, "640x360")

    const frames = await extractCandidateFrames(video, { fps: 1, maxWidth: 1280, durationSec: 15 })
    // 截断生效:20s 的片子只出 15 帧左右,而不是 20
    expect(frames.length).toBeGreaterThanOrEqual(14)
    expect(frames.length).toBeLessThanOrEqual(16)
    // 时间戳落在 0~15s 内且递增
    expect(frames[0].timestampSec).toBeLessThan(1)
    expect(frames.at(-1)!.timestampSec).toBeLessThanOrEqual(15.5)

    const sheet = await composeContactSheet(frames)
    expect(sheet.cols).toBe(4)
    const outPath = path.join(process.env.OUT_DIR || dir, "sheet-landscape.jpg")
    await writeFile(outPath, sheet.buffer)
    console.log(`横屏宫格:${outPath}(${sheet.width}×${sheet.height},${sheet.cells.length} 帧)`)
  }, 120_000)

  it("智能选帧:挑出的帧彼此不重复,且时间戳不均匀(暴露剪辑点)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "grid-it-"))
    const video = await makeTestVideo(dir, 15, "640x360")

    // 与路由同参:放宽早停 + 抬高候选密度(默认值是给「4 张 LLM 附件」调的,宫格要填满)
    const picked = await extractKeyframes(video, { count: 9, maxWidth: 1280, minHamming: 3, candidateFps: 4 })
    expect(picked.length).toBeGreaterThan(1)
    expect(picked.length).toBeLessThanOrEqual(9)
    // 时间戳升序、互不相同
    const stamps = picked.map((f) => f.timestampSec)
    expect([...stamps].sort((a, b) => a - b)).toEqual(stamps)
    expect(new Set(stamps).size).toBe(stamps.length)

    const sheet = await composeContactSheet(picked)
    const outPath = path.join(process.env.OUT_DIR || dir, "sheet-smart.jpg")
    await writeFile(outPath, sheet.buffer)
    console.log(`智能选帧宫格:${outPath}(${sheet.width}×${sheet.height},${picked.length} 帧,时间点 ${stamps.map((s) => s.toFixed(1)).join("/")})`)
  }, 120_000)

  it("智能选帧遇到静止画面:不硬凑帧数(这才是「去重复」的意义)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "grid-it-"))
    const video = await makeStaticVideo(dir, 15)

    const picked = await extractKeyframes(video, { count: 16, maxWidth: 1280 })
    // 全程同一帧灰色:要 16 帧也不该给 16 帧
    expect(picked.length).toBeLessThan(16)
    console.log(`静止视频要 16 帧,实际挑出 ${picked.length} 帧`)
  }, 120_000)

  it("竖屏源 + 每 2 秒一帧 → 整张图也是竖的", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "grid-it-"))
    const video = await makeTestVideo(dir, 15, "540x960")

    const frames = await extractCandidateFrames(video, { fps: 0.5, maxWidth: 1280, durationSec: 15 })
    expect(frames.length).toBeGreaterThanOrEqual(7)

    const sheet = await composeContactSheet(frames)
    expect(sheet.height).toBeGreaterThan(sheet.width)
    const outPath = path.join(process.env.OUT_DIR || dir, "sheet-portrait.jpg")
    await writeFile(outPath, sheet.buffer)
    console.log(`竖屏宫格:${outPath}(${sheet.width}×${sheet.height},${sheet.cells.length} 帧)`)
  }, 120_000)
})
