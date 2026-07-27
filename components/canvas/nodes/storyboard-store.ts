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

/// 生成分镜图/分镜视频(kind=frame|video):共享 busy + 成功后更新缓存记录
export async function generateShotMedia(
  scriptNodeId: string,
  kind: "frame" | "video",
  shotId: string,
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
      body: JSON.stringify({ nodeId: scriptNodeId, shotId }),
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

/// 更新某分镜的提示词(弹窗编辑,失焦保存)
export async function patchShotPrompt(scriptNodeId: string, shotId: string, patch: Partial<Shot>): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  if (e.record) {
    e.record = { ...e.record, shots: e.record.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)) }
    notify(e)
  }
  await fetch(`/api/projects/${e.projectId}/storyboard`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: scriptNodeId, shotId, shot: patch }),
  }).catch(() => {})
}
