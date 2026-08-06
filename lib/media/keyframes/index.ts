// ─────────────────────────────────────────────────────────────────────────────
// 关键帧抽取(基础设施服务)—— 门面。
//
// 目标:从视频中抽出「信息量大、彼此差异最大」的 K 帧(供视觉 LLM 理解视频、
//       封面挑选、片段解析等),替代"固定间隔抽帧"(相邻帧近似,浪费视觉 token)。
//
// 算法(方案②,设计文档 docs/specs/2026-07-28-keyframe-extraction.md):
//   密集候选(ffmpeg fps 抽样,进程外)
//     → dHash 感知指纹 + 拉普拉斯锐度(sharp)
//     → 糊帧过滤 → 最远点采样(最大化帧间汉明距离,近重复早停)
//
// 分层(本目录即边界,业务不触内部模块):
//   types.ts    类型与默认参数
//   ffmpeg.ts   候选帧提取 + 临时文件(IO,进程外 spawn)
//   hash.ts     感知指纹 / 锐度(sharp)
//   sampling.ts 选帧算法(纯函数,单测覆盖)
//   index.ts    门面:extractKeyframes / extractKeyframesFromUrl
//
// 边界:本服务只管「视频 → 帧 Buffer」;上传 OSS / 落库 / 鉴权是调用方(业务层)的事。
// 服务端专用(child_process/sharp),不得进客户端 bundle。
// ─────────────────────────────────────────────────────────────────────────────

import { downloadToTemp, extractCandidateFrames } from "./ffmpeg"
import { dHash, hamming, sharpness } from "./hash"
import { farthestPointSampling, filterBlurry } from "./sampling"
import { DEFAULT_OPTIONS, type ExtractOptions, type Keyframe, type KeyframeCandidate } from "./types"

export type { ExtractOptions, Keyframe } from "./types"
export { hamming } // 偶有调用方需要复用距离度量(如去重)

/// 从本地视频文件抽关键帧(核心入口)
export async function extractKeyframes(videoPath: string, options?: ExtractOptions): Promise<Keyframe[]> {
  const opts = { ...DEFAULT_OPTIONS, ...options }

  // ① 密集候选(这一步的 fps 只是取材,不是结果)
  const rawFrames = await extractCandidateFrames(videoPath, {
    fps: opts.candidateFps,
    maxWidth: opts.maxWidth,
  })
  if (rawFrames.length === 0) return []

  // ② 每帧算感知指纹 + 锐度(并行;小图,开销以毫秒计)
  const candidates: KeyframeCandidate[] = await Promise.all(
    rawFrames.map(async (f) => ({
      ...f,
      hash: await dHash(f.buffer),
      sharpness: await sharpness(f.buffer),
    })),
  )

  // ③ 糊帧过滤 → ④ 最远点采样(差异最大化,近重复早停 + 最小时间间隔)
  const kept = filterBlurry(candidates, opts.count)
  const picked = farthestPointSampling(candidates, kept, opts.count, opts.minHamming, opts.minGapSec)

  return picked.map((i) => ({ buffer: candidates[i].buffer, timestampSec: candidates[i].timestampSec }))
}

/// 便捷入口:远程视频(OSS/临时 URL)→ 临时落盘 → 抽帧 → 清理
export async function extractKeyframesFromUrl(url: string, options?: ExtractOptions): Promise<Keyframe[]> {
  const tmp = await downloadToTemp(url)
  try {
    return await extractKeyframes(tmp.path, options)
  } finally {
    await tmp.cleanup()
  }
}
