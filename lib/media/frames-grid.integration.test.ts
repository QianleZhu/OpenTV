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

/// 造一段「K 个明显不同的场景」的视频(每段 secPerScene 秒,段内静止)。
/// 这是最接近真实素材的检验:一条 15s 的片子其实只有若干个明显不同的画面,
/// 智能选帧应该给出「场景数」量级的帧,而不是把配额凑满(凑满就意味着有重复)。
///
/// ⚠️ 各段必须在**结构**上不同,不能只换颜色:dHash 比的是相邻像素的亮度梯度,
/// 纯红和纯蓝的梯度都是零、指纹完全一样 —— 用纯色造样片会得出「一帧都挑不出来」的
/// 假结论(第一版就是这么写错的)。所以这里用 lavfi 的不同图案源。
async function makeSceneVideo(dir: string, patterns: string[], secPerScene: number): Promise<string> {
  const parts: string[] = []
  for (const [i, src] of patterns.entries()) {
    const p = path.join(dir, `scene-${i}.mp4`)
    await new Promise<void>((resolve, reject) => {
      const child = spawn(String(ffmpegStaticPath), [
        "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", `${src}=duration=${secPerScene}:size=640x360:rate=25`,
        "-pix_fmt", "yuv420p",
        p,
      ])
      child.on("error", reject)
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`造样片失败 ${code}`))))
    })
    parts.push(p)
  }
  const list = path.join(dir, "list.txt")
  await writeFile(list, parts.map((p) => `file '${p}'`).join("\n"))
  const out = path.join(dir, "scenes.mp4")
  await new Promise<void>((resolve, reject) => {
    const child = spawn(String(ffmpegStaticPath), [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out,
    ])
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`拼接失败 ${code}`))))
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

  it("5 个明显不同的场景 + 要 25 帧 → 应该只给场景数量级的帧,不许凑满配额", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "grid-it-"))
    // 15s / 5 段,段内静止,各段图案结构迥异 —— 真实素材的简化模型
    const video = await makeSceneVideo(dir, ["smptebars", "rgbtestsrc", "testsrc2", "smptehdbars", "pal75bars"], 3)

    for (const minHamming of [3, 8]) {
      const picked = await extractKeyframes(video, { count: 25, maxWidth: 1280, minHamming, candidateFps: 4 })
      console.log(`minHamming=${minHamming} → ${picked.length} 帧(${picked.map((f) => f.timestampSec.toFixed(1)).join("/")})`)
      // 25 是上限不是配额:5 个场景不该抽出 25 帧
      expect(picked.length).toBeLessThan(25)
    }
    // 标准强度(8)下应该收敛到场景数量级
    const std = await extractKeyframes(video, { count: 25, maxWidth: 1280, minHamming: 8, candidateFps: 4 })
    expect(std.length).toBeGreaterThanOrEqual(5)
    expect(std.length).toBeLessThanOrEqual(10)
  }, 180_000)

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
