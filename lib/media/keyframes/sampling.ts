// 关键帧抽取(基础设施)—— 选帧算法(纯函数,可单测,不依赖 IO)。
//
// 两步:
// ① 糊帧过滤:锐度 < 中位数 × 阈值 的候选(多为运动模糊)剔除,但保证剩余数量 ≥ 目标数
// ② 最远点采样(farthest-point sampling):从首帧(定场构图)开始,每次选
//    「与已选集合的最小汉明距离最大」的候选——直接最大化所选帧之间的视觉差异,
//    这就是"张张信息量大、彼此相差最大"的形式化定义。
//    若最优候选的差异仍低于 minHamming(画面几乎静止),提前停止,不硬凑数量。

import { hamming } from "./hash"

type Sample = { hash: Uint8Array; sharpness: number }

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
/// minHamming > 0 时启用早停:候选与已选的差异都低于该值就不再选(避免近重复凑数)。
export function farthestPointSampling(
  items: Sample[],
  candidates: number[],
  count: number,
  minHamming = 0,
): number[] {
  if (candidates.length === 0 || count <= 0) return []
  const selected: number[] = [candidates[0]] // 首帧:通常是本镜的定场构图,必选
  // 每个候选到「已选集合」的最小距离(增量维护,O(n·k))
  const minDist = new Map<number, number>()
  for (const c of candidates) {
    if (c !== candidates[0]) minDist.set(c, hamming(items[c].hash, items[candidates[0]].hash))
  }
  while (selected.length < count && minDist.size > 0) {
    let best = -1
    let bestDist = -1
    for (const [c, d] of minDist) {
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
