"use client"

// 脚本节点 Storyboard 记录的客户端共享缓存:资产图/分镜图/分镜视频子节点 + 组壳共用一份,
// 按 scriptNodeId 去重轮询(12s),生成中状态(busy)也在这里共享——单格生成与整组批量
// 用同一套 spinner。useSyncExternalStore 订阅。

import { useCallback, useSyncExternalStore } from "react"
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
  } catch {
    /* 网络抖动:下轮轮询再试 */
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
  return { record: e?.record ?? null, busy: e?.busy ?? new Set<string>() }
}

export function isBusy(scriptNodeId: string, kind: string, shotId: string): boolean {
  return entries.get(scriptNodeId)?.busy.has(`${kind}:${shotId}`) ?? false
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
  if (e.busy.has(key)) return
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
          s.id === shotId ? { ...s, ...(kind === "frame" ? { frameUrl: url } : { videoUrl: url }) } : s,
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
  params?: { prompt?: string; model?: string },
): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  const key = `asset:${assetId}`
  if (e.busy.has(key)) return
  e.busy.add(key)
  notify(e)
  try {
    const asset = e.record?.assets.find((a) => a.id === assetId)
    const prompt = (params?.prompt || asset?.imagePrompt || asset?.description || asset?.name || "").trim()
    const res = await fetch(`/api/projects/${e.projectId}/storyboard/asset-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, assetId, prompt, model: params?.model }),
    })
    const j = (await res.json().catch(() => null)) as { imageUrl?: string; error?: string } | null
    if (!res.ok) throw new Error(j?.error || "生成失败")
    if (e.record && j?.imageUrl) {
      e.record = {
        ...e.record,
        assets: e.record.assets.map((a) => (a.id === assetId ? { ...a, imageUrl: j.imageUrl } : a)),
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
