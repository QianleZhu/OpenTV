// 「生成中」持久化标记的共享判定(服务端路由闸门 + 客户端 busy 合并共用一份)。
//
// 为什么存在:资产图/分镜图/分镜视频的生成结果一直是服务端落库的,但「正在生成」
// 只活在客户端内存里 —— 刷新页面 spinner 就没了,用户以为任务丢了会再点一次,
// 而原任务其实还在跑,等于同一格花两次钱。标记写进 Storyboard 记录(generatingAt 系列
// 字段)后,刷新靠 12s 轮询把 spinner 找回来,路由靠它拒掉重复触发。
//
// 过期窗口:标记只在窗口内有效 —— 服务端崩溃/超时可能来不及清标记,不设窗口这一格
// 就永远「生成中」。窗口略大于对应路由的 maxDuration(生图 300s / 生视频 1800s)。

import type { ScriptAsset, Shot } from "./types"

export const IMAGE_GENERATING_WINDOW_MS = 6 * 60_000
export const VIDEO_GENERATING_WINDOW_MS = 32 * 60_000

/// 标记是否仍算「生成中」(在窗口内)。空值/坏时间戳都算不在生成。
export function isGenerating(at: string | null | undefined, windowMs: number, now = Date.now()): boolean {
  if (!at) return false
  const t = Date.parse(at)
  return Number.isFinite(t) && now - t >= 0 && now - t < windowMs
}

/// 从记录推导仍在生成中的 busy 键(`asset:{id}` / `frame:{id}` / `video:{id}`),
/// 与 storyboard-store 客户端内存 busy 的键一致,便于两边直接合并。
export function generatingKeys(
  rec: { assets?: ScriptAsset[]; shots?: Shot[] } | null | undefined,
  now = Date.now(),
): Set<string> {
  const keys = new Set<string>()
  if (!rec) return keys
  for (const a of rec.assets ?? []) {
    if (a.generatingTaskId || isGenerating(a.generatingAt, IMAGE_GENERATING_WINDOW_MS, now)) keys.add(`asset:${a.id}`)
  }
  for (const s of rec.shots ?? []) {
    if (s.frameTaskId || isGenerating(s.frameGeneratingAt, IMAGE_GENERATING_WINDOW_MS, now)) keys.add(`frame:${s.id}`)
    if (s.videoTaskId || isGenerating(s.videoGeneratingAt, VIDEO_GENERATING_WINDOW_MS, now)) keys.add(`video:${s.id}`)
  }
  return keys
}
