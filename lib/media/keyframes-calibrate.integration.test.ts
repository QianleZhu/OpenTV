// 智能选帧的**真实素材校准工具**。给一条真视频,打印不同去重强度下抽出多少帧、哪些时间点,
// 用来定 minHamming / minGapSec 的默认值。
//
// 为什么必须用真视频:dHash 缩到 9×8 灰度,粒度极粗。合成样片(纯色、小方块滑动)全落在它的
// 盲区里——纯色的梯度恒为零、指纹完全相同;小方块在 9×8 网格上不足一格。用合成素材调这个
// 阈值只会得出错误结论(实测踩过三次)。真实素材里人物占画面很大比例,才落在有效区间。
//
// 跑法:
//   IT_VIDEO_URL=https://… RUN_KF_CALIBRATE=1 npm test -- keyframes-calibrate
// 只读视频、只算指纹,不调任何模型,不花钱。

import { writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { downloadToTemp } from "./keyframes/ffmpeg"
import { extractKeyframes } from "./keyframes"
import { composeContactSheet } from "./contact-sheet"
import { trimVideoToTemp } from "./trim"
import { DEDUPE_LEVELS } from "@/lib/canvas/node-presets"

const videoUrl = process.env.IT_VIDEO_URL ?? ""
const enabled = process.env.RUN_KF_CALIBRATE === "1" && !!videoUrl

describe.skipIf(!enabled)("智能选帧校准 · 真实视频(需 RUN_KF_CALIBRATE=1 + IT_VIDEO_URL)", () => {
  it("打印各去重强度下的帧数与时间点", async () => {
    const video = await downloadToTemp(videoUrl)
    try {
      for (const minHamming of [3, 5, 8, 10, 12, 14, 16]) {
        for (const minGapSec of [0, 0.5, 1]) {
          const picked = await extractKeyframes(video.path, {
            count: 25,
            maxWidth: 1280,
            candidateFps: 4,
            minHamming,
            minGapSec,
          })
          const stamps = picked.map((f) => f.timestampSec.toFixed(1)).join(" ")
          console.log(`minHamming=${String(minHamming).padStart(2)} gap=${minGapSec}s → ${String(picked.length).padStart(2)} 帧  ${stamps}`)
        }
      }
      expect(true).toBe(true)
    } finally {
      await video.cleanup()
    }
  }, 600_000)

  it("按三档去重各出一张宫格图(与线上路由同参),落盘肉眼比对", async () => {
    const source = await downloadToTemp(videoUrl)
    const trim = await trimVideoToTemp(source.path, 15)
    try {
      for (const [level, opts] of Object.entries(DEDUPE_LEVELS)) {
        const picked = await extractKeyframes(trim.path, {
          count: 25,
          maxWidth: 1280,
          candidateFps: 4,
          ...opts,
        })
        const sheet = await composeContactSheet(picked)
        const out = path.join(process.env.OUT_DIR || tmpdir(), `sheet-${level}.jpg`)
        await writeFile(out, sheet.buffer)
        console.log(
          `${level.padEnd(8)} (mh=${opts.minHamming} gap=${opts.minGapSec}s) → ${picked.length} 帧 ${sheet.cols}×${sheet.rows} ${sheet.width}×${sheet.height}  ${out}`,
        )
      }
      expect(true).toBe(true)
    } finally {
      await trim.cleanup()
      await source.cleanup()
    }
  }, 600_000)
})
