"use client"

// 脚本节点 Storyboard 记录的客户端共享缓存:资产图/分镜图/分镜视频子节点 + 组壳共用一份,
// 按 scriptNodeId 去重轮询(12s),生成中状态(busy)也在这里共享——单格生成与整组批量
// 用同一套 spinner。useSyncExternalStore 订阅。

import { useCallback, useSyncExternalStore } from "react"
import { generatingKeys } from "@/lib/script/generating"
import type { Shot, StoryboardRecord } from "@/lib/script/types"

type Entry = {
  projectId: string
  record: StoryboardRecord | null
  busy: Set<string> // `${kind}:${shotId}`
  listeners: Set<() => void>
  timer: ReturnType<typeof setInterval> | null
  version: number
}

const entries = new Map<string, Entry>()

// 生效的 busy = 本地内存(本会话刚发起的请求,即时反馈)∪ 记录里的持久标记(服务端在
// 生成路由开头写入,刷新页面后靠轮询找回 spinner —— 否则用户以为任务丢了会重复点、重复扣钱)
function effectiveBusy(e: Entry): Set<string> {
  const merged = generatingKeys(e.record)
  for (const k of e.busy) merged.add(k)
  return merged
}

function getEntry(projectId: string, scriptNodeId: string): Entry {
  let e = entries.get(scriptNodeId)
  if (!e) {
    e = { projectId, record: null, busy: new Set(), listeners: new Set(), timer: null, version: 0 }
    entries.set(scriptNodeId, e)
  }
  return e
}

function notify(e: Entry) {
  e.version++
  for (const l of e.listeners) l()
}

async function refresh(scriptNodeId: string): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  try {
    const res = await fetch(`/api/projects/${e.projectId}/storyboard?nodeId=${scriptNodeId}`, { cache: "no-store" })
    if (!res.ok) return
    e.record = (await res.json()) as StoryboardRecord | null
    notify(e)
    reconcile(e, scriptNodeId)
  } catch {
    /* 网络抖动:下轮轮询再试 */
  }
}

// 悬挂任务对账:记录里有「生成中」标记、但本会话没有请求在等它(刷新过页面/别的会话
// 提交的),打 /storyboard/resolve 问任务的真实状态 —— 完成收结果、失败清标记,
// 不用干等过期窗口。每格同时只发一个对账请求;对完账有变化就再拉一次记录。
const resolving = new Set<string>()

function reconcile(e: Entry, scriptNodeId: string): void {
  for (const key of generatingKeys(e.record)) {
    if (e.busy.has(key)) continue // 本会话自己在等的,由那个请求收尾
    const guard = `${scriptNodeId}|${key}`
    if (resolving.has(guard)) continue
    const [kind, id] = key.split(":") // asset:{id} / frame:{id} / video:{id}
    resolving.add(guard)
    void fetch(`/api/projects/${e.projectId}/storyboard/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, kind, id }),
    })
      .then(async (res) => {
        const j = (await res.json().catch(() => null)) as { status?: string } | null
        // done/failed/idle 都意味着标记或结果变了 → 立刻拉最新记录,别等下一轮 12s
        if (res.ok && j?.status && j.status !== "running") await refresh(scriptNodeId)
      })
      .catch(() => {
        /* 对账失败(离线/没密钥):下轮轮询再试 */
      })
      .finally(() => {
        resolving.delete(guard)
      })
  }
}

function subscribe(projectId: string, scriptNodeId: string, cb: () => void): () => void {
  const e = getEntry(projectId, scriptNodeId)
  e.listeners.add(cb)
  if (!e.timer) {
    void refresh(scriptNodeId)
    e.timer = setInterval(() => void refresh(scriptNodeId), 12_000)
  }
  return () => {
    e.listeners.delete(cb)
    if (e.listeners.size === 0 && e.timer) {
      clearInterval(e.timer)
      e.timer = null
    }
  }
}

/// 订阅某脚本节点的记录 + busy 状态(版本号驱动重渲)
export function useStoryboard(projectId: string | undefined, scriptNodeId: string | undefined) {
  const sub = useCallback(
    (cb: () => void) => (projectId && scriptNodeId ? subscribe(projectId, scriptNodeId, cb) : () => {}),
    [projectId, scriptNodeId],
  )
  useSyncExternalStore(
    sub,
    () => (scriptNodeId ? (entries.get(scriptNodeId)?.version ?? 0) : 0),
    () => 0,
  )
  const e = scriptNodeId ? entries.get(scriptNodeId) : undefined
  return { record: e?.record ?? null, busy: e ? effectiveBusy(e) : new Set<string>() }
}

export function isBusy(scriptNodeId: string, kind: string, shotId: string): boolean {
  const e = entries.get(scriptNodeId)
  return e ? effectiveBusy(e).has(`${kind}:${shotId}`) : false
}

/// 生成分镜图/分镜视频(kind=frame|video):共享 busy + 成功后更新缓存记录。
/// params 透传生成参数(模型/画幅/分辨率/时长/音频)。
export async function generateShotMedia(
  scriptNodeId: string,
  kind: "frame" | "video",
  shotId: string,
  params?: Record<string, unknown>,
): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  const key = `${kind}:${shotId}`
  if (effectiveBusy(e).has(key)) return
  e.busy.add(key)
  notify(e)
  try {
    const res = await fetch(`/api/projects/${e.projectId}/storyboard/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, shotId, ...(params ?? {}) }),
    })
    const j = (await res.json().catch(() => null)) as { frameUrl?: string; videoUrl?: string; error?: string } | null
    if (!res.ok) throw new Error(j?.error || "生成失败")
    const url = kind === "frame" ? j?.frameUrl : j?.videoUrl
    if (e.record && url) {
      e.record = {
        ...e.record,
        shots: e.record.shots.map((s) =>
          s.id === shotId
            ? {
                ...s,
                // 顺手清持久标记:轮询可能在生成期间把 generatingAt 带进了缓存,不清会多转 12s
                ...(kind === "frame"
                  ? { frameUrl: url, frameGeneratingAt: null }
                  : { videoUrl: url, videoGeneratingAt: null }),
              }
            : s,
        ),
      }
    }
  } finally {
    e.busy.delete(key)
    notify(e)
  }
}

/// 生成绑定资产的设定图(资产图节点=图片节点绑定 assetId):共享 busy(键 asset:assetId)
export async function generateAssetMedia(
  scriptNodeId: string,
  assetId: string,
  params?: { prompt?: string; model?: string; size?: string; resolution?: string },
): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  const key = `asset:${assetId}`
  if (effectiveBusy(e).has(key)) return
  e.busy.add(key)
  notify(e)
  try {
    const asset = e.record?.assets.find((a) => a.id === assetId)
    const prompt = (params?.prompt || asset?.imagePrompt || asset?.description || asset?.name || "").trim()
    const res = await fetch(`/api/projects/${e.projectId}/storyboard/asset-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, assetId, ...params, prompt }),
    })
    const j = (await res.json().catch(() => null)) as { imageUrl?: string; error?: string } | null
    if (!res.ok) throw new Error(j?.error || "生成失败")
    if (e.record && j?.imageUrl) {
      e.record = {
        ...e.record,
        assets: e.record.assets.map((a) =>
          a.id === assetId ? { ...a, imageUrl: j.imageUrl, generatingAt: null } : a,
        ),
      }
    }
  } finally {
    e.busy.delete(key)
    notify(e)
  }
}

/// 更新绑定资产的字段(提示词编辑等,防抖落库)
export function patchAssetData(scriptNodeId: string, assetId: string, patch: Record<string, unknown>): void {
  const e = entries.get(scriptNodeId)
  if (!e) return
  if (e.record) {
    e.record = {
      ...e.record,
      assets: e.record.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)),
    }
    notify(e)
  }
  debouncedWrite(`asset:${scriptNodeId}:${assetId}`, patch, (merged) => {
    void fetch(`/api/projects/${e.projectId}/storyboard`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, assetId, asset: merged }),
    }).catch(() => {})
  })
}

// 编辑写回防抖:本地缓存立即更新(输入不卡),PATCH 合并 600ms 后发一次
const pendingWrites = new Map<string, { timer: ReturnType<typeof setTimeout>; patch: Record<string, unknown> }>()

function debouncedWrite(key: string, patch: Record<string, unknown>, send: (merged: Record<string, unknown>) => void) {
  const prev = pendingWrites.get(key)
  const merged = { ...(prev?.patch ?? {}), ...patch }
  if (prev) clearTimeout(prev.timer)
  pendingWrites.set(key, {
    patch: merged,
    timer: setTimeout(() => {
      pendingWrites.delete(key)
      send(merged)
    }, 600),
  })
}

/// 更新某分镜的字段(composer 编辑,防抖落库)
export function patchShotPrompt(scriptNodeId: string, shotId: string, patch: Partial<Shot>): void {
  const e = entries.get(scriptNodeId)
  if (!e) return
  if (e.record) {
    e.record = { ...e.record, shots: e.record.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)) }
    notify(e)
  }
  debouncedWrite(`shot:${scriptNodeId}:${shotId}`, patch as Record<string, unknown>, (merged) => {
    void fetch(`/api/projects/${e.projectId}/storyboard`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, shotId, shot: merged }),
    }).catch(() => {})
  })
}
