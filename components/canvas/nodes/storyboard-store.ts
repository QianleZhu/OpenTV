"use client"

// 脚本节点 Storyboard 记录的客户端共享缓存:资产图/分镜图/分镜视频子节点 + 组壳共用一份,
// 按 scriptNodeId 去重轮询(12s),生成中状态(busy)也在这里共享——单格生成与整组批量
// 用同一套 spinner。useSyncExternalStore 订阅。

import { useCallback, useSyncExternalStore } from "react"
import { flushStoryboards, storyboardEpoch, writeStoryboard } from "./storyboard-writes"
import { generatingKeys } from "@/lib/script/generating"
import type { Shot, StoryboardRecord } from "@/lib/script/types"

type Entry = {
  projectId: string
  scriptNodeId: string
  record: StoryboardRecord | null
  busy: Set<string> // `${kind}:${shotId}`
  listeners: Set<() => void>
  timer: ReturnType<typeof setInterval> | null
  version: number
}

const POLL_INTERVAL_MS = 12_000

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
    e = { projectId, scriptNodeId, record: null, busy: new Set(), listeners: new Set(), timer: null, version: 0 }
    entries.set(scriptNodeId, e)
  }
  return e
}

// 只在确实有东西在生成时才轮询:分镜生成中(status=running),或记录里还挂着生成中标记
// (刷新后靠它找回 spinner)。空闲时停掉定时器,避免画布挂着节点就每 12s 无意义地请求。
function hasPending(e: Entry): boolean {
  if (e.busy.size > 0) return true
  const rec = e.record
  if (!rec) return false
  return rec.status === "running" || generatingKeys(rec).size > 0
}

function syncTimer(e: Entry) {
  const pending = e.listeners.size > 0 && hasPending(e)
  if (pending && !e.timer) {
    e.timer = setInterval(() => void refresh(e.scriptNodeId), POLL_INTERVAL_MS)
  } else if (!pending && e.timer) {
    clearInterval(e.timer)
    e.timer = null
  }
}

function notify(e: Entry) {
  e.version++
  syncTimer(e)
  for (const l of e.listeners) l()
}

export async function refresh(scriptNodeId: string): Promise<void> {
  const e = entries.get(scriptNodeId)
  if (!e) return
  try {
    const epoch = storyboardEpoch(e.projectId, scriptNodeId)
    if (epoch === null) return
    const version = e.version
    const res = await fetch(`/api/projects/${e.projectId}/storyboard?nodeId=${scriptNodeId}`, { cache: "no-store" })
    if (!res.ok) return
    const next = (await res.json()) as StoryboardRecord | null
    // 等待网络时可能有编辑、确认或生成结果回填。
    if (version !== e.version || epoch !== storyboardEpoch(e.projectId, scriptNodeId)) return
    e.record = next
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
  // 首个订阅者进来先读一次;是否开定时轮询交给 syncTimer(只有有生成任务时才开)
  if (e.listeners.size === 1) void refresh(scriptNodeId)
  syncTimer(e)
  return () => {
    e.listeners.delete(cb)
    syncTimer(e)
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
    await flushStoryboards(e.projectId, scriptNodeId)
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
    await flushStoryboards(e.projectId, scriptNodeId)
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
  void writeStoryboard(e.projectId, scriptNodeId, { assetId, asset: patch }, "asset")
}

/// 更新某分镜的字段(composer 编辑,防抖落库)
export function patchShotPrompt(scriptNodeId: string, shotId: string, patch: Partial<Shot>): void {
  const e = entries.get(scriptNodeId)
  if (!e) return
  if (e.record) {
    e.record = { ...e.record, shots: e.record.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)) }
    notify(e)
  }
  void writeStoryboard(e.projectId, scriptNodeId, { shotId, shot: patch }, "shot")
}
