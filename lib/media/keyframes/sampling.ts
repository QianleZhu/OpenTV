// 关键帧抽取(基础设施)—— 选帧算法(纯函数,可单测,不依赖 IO)。
//
// 两步:
// ① 糊帧过滤:锐度 < 中位数 × 阈值 的候选(多为运动模糊)剔除,但保证剩余数量 ≥ 目标数
// ② 最远点采样(farthest-point sampling):从首帧(定场构图)开始,每次选
//    「与已选集合的最小汉明距离最大」的候选——直接最大化所选帧之间的视觉差异,
//    这就是"张张信息量大、彼此相差最大"的形式化定义。
//    若最优候选的差异仍低于 minHamming(画面几乎静止),提前停止,不硬凑数量。

import { hamming } from "./hash"

type Sample = { hash: Uint8Array; sharpness: number; timestampSec?: number }

/// 糊帧过滤:返回保留的候选下标(至少保留 keepAtLeast 个,按锐度排序补足)
export function filterBlurry(items: Sample[], keepAtLeast: number, ratio = 0.5): number[] {
  if (items.length === 0) return []
  const sorted = [...items.map((s) => s.sharpness)].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  const keep = items.map((s, i) => ({ i, s })).filter(({ s }) => s.sharpness >= median * ratio)
  if (keep.length >= Math.min(keepAtLeast, items.length)) return keep.map(({ i }) => i)
  // 过滤过狠(比如整段都在动):按锐度从高到低补足
  return items
    .map((s, i) => ({ i, sharpness: s.sharpness }))
    .sort((a, b) => b.sharpness - a.sharpness)
    .slice(0, Math.min(keepAtLeast, items.length))
    .map(({ i }) => i)
    .sort((a, b) => a - b)
}

/// 最远点采样:在 candidates(下标指向 items)里选 ≤count 个,返回按时间序的下标。
/// - minHamming > 0:早停阈值。候选与已选的差异都低于该值就不再选(避免近重复凑数)。
/// - minGapSec > 0:任意两张所选帧的时间间隔不得小于该值。
///
/// 为什么要有时间间隔这道闸:最远点采样只看**视觉距离**,完全不看时间。实测(15s 穿搭视频,
/// 要 25 帧)选出的帧里出现了 4.1s / 4.4s / 4.6s 三张几乎同一姿势——它们两两的汉明距离恰好
/// 都刚过阈值,于是全被收进来凑满了配额。dHash 只有 64 bit、又缩到 9×8 灰度,靠调阈值很难
/// 稳定区分「换了个姿势」和「同一姿势抖了一下」;而「同半秒内的两帧不可能是两个分镜」这条
/// 与内容无关,拿时间当第二把闸比继续抠阈值可靠得多。
export function farthestPointSampling(
  items: Sample[],
  candidates: number[],
  count: number,
  minHamming = 0,
  minGapSec = 0,
): number[] {
  if (candidates.length === 0 || count <= 0) return []
  const selected: number[] = [candidates[0]] // 首帧:通常是本镜的定场构图,必选
  const tooClose = (c: number) =>
    minGapSec > 0 &&
    selected.some((s) => {
      const a = items[c].timestampSec
      const b = items[s].timestampSec
      return a !== undefined && b !== undefined && Math.abs(a - b) < minGapSec
    })

  // 每个候选到「已选集合」的最小距离(增量维护,O(n·k))
  const minDist = new Map<number, number>()
  for (const c of candidates) {
    if (c !== candidates[0]) minDist.set(c, hamming(items[c].hash, items[candidates[0]].hash))
  }
  while (selected.length < count && minDist.size > 0) {
    let best = -1
    let bestDist = -1
    for (const [c, d] of minDist) {
      // 时间上挨太近的直接出局(不是 break:后面可能还有离得远、视觉差异也够的)
      if (tooClose(c)) {
        minDist.delete(c)
        continue
      }
      if (d > bestDist) {
        best = c
        bestDist = d
      }
    }
    if (best === -1 || bestDist < minHamming) break // 剩余全是近重复:不硬凑
    selected.push(best)
    minDist.delete(best)
    for (const [c, d] of minDist) {
      const nd = hamming(items[c].hash, items[best].hash)
      if (nd < d) minDist.set(c, nd)
    }
  }
  return selected.sort((a, b) => a - b)
}
