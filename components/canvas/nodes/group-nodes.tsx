"use client"

// 组节点(对齐 LibTV):从脚本节点「拉出」的三种组——
//   资产组(assetGroup):展示分镜资产的设定图,连到脚本节点
//   分镜图组(shotGroup kind=frames):每镜一格,骨架 → 单格生成 / 整组生成分镜图
//   分镜视频组(shotGroup kind=videos):每镜一格,骨架 → 单格 / 整组调 Seedance 生成分镜视频
// 数据都来自脚本节点的 Storyboard 记录(data.scriptNodeId);生成结果由服务端写回记录,
// 组件本地同步 + 轮询刷新。点击格子 → 弹窗:查看/编辑提示词 + 资产图锚定(@图片N)+ 生成。

import { memo, useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { NodeToolbar, Position, type NodeProps } from "@xyflow/react"
import { Check, Clapperboard, Image as ImageIcon, Images, Loader2, Sparkles, Video, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { collectAssetRefs } from "@/lib/script/refs"
import type { Shot, StoryboardRecord } from "@/lib/script/types"
import { useCanvas } from "../canvas-context"
import { NodePorts } from "./node-ports"

type GroupKind = "frames" | "videos"
type GroupData = { scriptNodeId?: string; kind?: GroupKind; title?: string }

/// 读取 + 轮询脚本节点的 Storyboard 记录(组节点共用)
function useStoryboard(scriptNodeId?: string) {
  const { projectId } = useCanvas()
  const [record, setRecord] = useState<StoryboardRecord | null>(null)
  const load = useCallback(async () => {
    if (!scriptNodeId) return null
    try {
      const res = await fetch(`/api/projects/${projectId}/storyboard?nodeId=${scriptNodeId}`, { cache: "no-store" })
      if (!res.ok) return null
      const rec = (await res.json()) as StoryboardRecord | null
      setRecord(rec)
      return rec
    } catch {
      return null
    }
  }, [projectId, scriptNodeId])
  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载(避免 effect 内同步 setState)
    const iv = setInterval(() => void load(), 12_000) // 工作台/其它组可能在改,轻量轮询保持同步
    return () => {
      clearTimeout(t)
      clearInterval(iv)
    }
  }, [load])
  return { projectId, record, setRecord, reload: load }
}

/* ── 分镜图组 / 分镜视频组 ── */

function ShotGroupInner({ data, selected }: NodeProps) {
  const d = (data ?? {}) as GroupData
  const kind: GroupKind = d.kind === "videos" ? "videos" : "frames"
  const { projectId, record, setRecord } = useStoryboard(d.scriptNodeId)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null) // 弹窗中的 shotId

  const shots = record?.shots ?? []
  const urlOf = (s: Shot) => (kind === "frames" ? s.frameUrl : s.videoUrl)
  const promptOf = (s: Shot) => (kind === "frames" ? s.imagePrompt : s.videoPrompt)
  const doneCount = shots.filter((s) => urlOf(s)).length
  const missing = shots.filter((s) => !urlOf(s) && promptOf(s))
  const Icon = kind === "frames" ? Images : Clapperboard
  const label = kind === "frames" ? "分镜图" : "分镜视频"

  const generate = useCallback(
    async (shotId: string) => {
      if (!d.scriptNodeId) return
      setErr(null)
      setBusy((p) => new Set(p).add(shotId))
      try {
        const res = await fetch(`/api/projects/${projectId}/storyboard/${kind === "frames" ? "frame" : "video"}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nodeId: d.scriptNodeId, shotId }),
        })
        const j = (await res.json().catch(() => null)) as { frameUrl?: string; videoUrl?: string; error?: string } | null
        if (!res.ok) throw new Error(j?.error || "生成失败")
        const url = kind === "frames" ? j?.frameUrl : j?.videoUrl
        setRecord((prev) =>
          prev
            ? {
                ...prev,
                shots: prev.shots.map((s) =>
                  s.id === shotId ? { ...s, ...(kind === "frames" ? { frameUrl: url } : { videoUrl: url }) } : s,
                ),
              }
            : prev,
        )
      } catch (e) {
        setErr(e instanceof Error ? e.message : "生成失败")
      } finally {
        setBusy((p) => {
          const n = new Set(p)
          n.delete(shotId)
          return n
        })
      }
    },
    [projectId, d.scriptNodeId, kind, setRecord],
  )

  // 整组生成:严格串行(视频尤其重;失败跳过继续)
  const [batching, setBatching] = useState(false)
  const batchAll = async () => {
    setBatching(true)
    try {
      for (const s of missing) await generate(s.id)
    } finally {
      setBatching(false)
    }
  }

  const openShot = open ? (shots.find((s) => s.id === open) ?? null) : null

  return (
    <div className="relative w-[600px]">
      <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
        <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-lg">
          <button
            onClick={() => void batchAll()}
            disabled={batching || missing.length === 0}
            className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {batching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {batching ? "整组生成中…" : `整组生成(${missing.length})`}
          </button>
          <span className="px-2 text-xs text-muted-foreground">
            {doneCount}/{shots.length} 已生成
          </span>
        </div>
      </NodeToolbar>

      <div
        className={cn(
          "flex w-full cursor-grab flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-xs font-medium text-ink">{d.title || `${label}组`}</span>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {doneCount}/{shots.length}
          </span>
        </div>

        {err && <p className="border-b border-border bg-destructive/5 px-3 py-1.5 text-[11px] text-destructive">{err}</p>}

        <div className="nowheel grid max-h-[560px] grid-cols-2 gap-2 overflow-y-auto p-2">
          {shots.length === 0 && (
            <p className="col-span-2 py-8 text-center text-xs text-muted-foreground/60">脚本节点还没有分镜</p>
          )}
          {shots.map((s) => {
            const url = urlOf(s)
            const isBusy = busy.has(s.id)
            return (
              <button
                key={s.id}
                onClick={() => setOpen(s.id)}
                className="nodrag group relative aspect-video overflow-hidden rounded-lg border border-border bg-background text-left transition-all hover:border-foreground/30"
                title={`${label}-#${s.id}`}
              >
                {isBusy ? (
                  <span className="flex h-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-vermilion" />
                    <span className="text-[10px]">生成中…</span>
                  </span>
                ) : url ? (
                  kind === "frames" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt={`分镜图-#${s.id}`} className="h-full w-full object-cover" />
                  ) : (
                    <video src={url} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
                  )
                ) : (
                  // 骨架
                  <span className="flex h-full flex-col items-center justify-center gap-2 px-4">
                    {kind === "frames" ? (
                      <ImageIcon className="h-4 w-4 text-muted-foreground/30" />
                    ) : (
                      <Video className="h-4 w-4 text-muted-foreground/30" />
                    )}
                    <span className="w-full space-y-1">
                      <span className="block h-1.5 w-2/3 rounded bg-muted" />
                      <span className="block h-1.5 w-full rounded bg-muted" />
                    </span>
                    {!promptOf(s) && <span className="text-[10px] text-muted-foreground/50">待合成提示词</span>}
                  </span>
                )}
                <span className="absolute left-1.5 top-1.5 flex h-5 min-w-5 items-center justify-center rounded bg-foreground/50 px-1 text-[10px] font-medium text-paper backdrop-blur-sm">
                  {s.id}
                </span>
                {url && !isBusy && (
                  <span className="absolute right-1.5 top-1.5 rounded bg-foreground/50 p-0.5 text-paper backdrop-blur-sm">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <NodePorts output={false} />

      {openShot && record && (
        <ShotCellModal
          kind={kind}
          shot={openShot}
          record={record}
          projectId={projectId}
          scriptNodeId={d.scriptNodeId!}
          busy={busy.has(openShot.id)}
          onClose={() => setOpen(null)}
          onGenerate={() => void generate(openShot.id)}
          onLocalPatch={(patch) =>
            setRecord((prev) =>
              prev ? { ...prev, shots: prev.shots.map((s) => (s.id === openShot.id ? { ...s, ...patch } : s)) } : prev,
            )
          }
        />
      )}
    </div>
  )
}
export const ShotGroupNode = memo(ShotGroupInner)

/* ── 格子弹窗:预览 + 提示词(可编辑,失焦保存)+ 资产图锚定 + 生成 ── */

function ShotCellModal({
  kind,
  shot,
  record,
  projectId,
  scriptNodeId,
  busy,
  onClose,
  onGenerate,
  onLocalPatch,
}: {
  kind: GroupKind
  shot: Shot
  record: StoryboardRecord
  projectId: string
  scriptNodeId: string
  busy: boolean
  onClose: () => void
  onGenerate: () => void
  onLocalPatch: (patch: Partial<Shot>) => void
}) {
  const label = kind === "frames" ? "分镜图" : "分镜视频"
  const url = kind === "frames" ? shot.frameUrl : shot.videoUrl
  const promptKey = kind === "frames" ? "imagePrompt" : "videoPrompt"
  const promptVal = (kind === "frames" ? shot.imagePrompt : shot.videoPrompt) ?? ""
  const [text, setText] = useState(promptVal)
  const refs = collectAssetRefs(promptVal, record.assets)

  const save = async () => {
    if (text === promptVal) return
    onLocalPatch({ [promptKey]: text } as Partial<Shot>)
    await fetch(`/api/projects/${projectId}/storyboard`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: scriptNodeId, shotId: shot.id, shot: { [promptKey]: text } }),
    }).catch(() => {})
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">
            {label}-#{shot.id}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {shot.duration ? `${shot.duration}s` : ""} · {shot.shotSize || ""}
            </span>
          </span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
          {/* 预览 */}
          <div className="flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-border bg-background">
            {busy ? (
              <span className="flex flex-col items-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-vermilion" />
                <span className="text-xs">生成中…{kind === "videos" ? "(视频较慢,可关闭弹窗等待)" : ""}</span>
              </span>
            ) : url ? (
              kind === "frames" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`${label}-#${shot.id}`} className="h-full w-full object-contain" />
              ) : (
                <video src={url} controls className="h-full w-full" />
              )
            ) : (
              <span className="text-xs text-muted-foreground/60">还没有{label},点下方生成</span>
            )}
          </div>

          {/* 资产图锚定(生成时作为 @图片N 参考图下发) */}
          {refs.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">资产图锚定(生成时按序作为参考图下发)</p>
              <div className="space-y-1.5">
                {refs.map((r) => (
                  <div key={r.asset.id} className="flex items-center gap-2 text-xs text-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.asset.imageUrl} alt={r.asset.name} className="h-9 w-14 rounded border border-border object-cover" />
                    <span>
                      {r.asset.kind === "character" ? "角色" : r.asset.kind === "scene" ? "场景" : "道具"}{" "}
                      <span className="font-medium">{r.asset.name}</span> 的参考图是{" "}
                      <span className="rounded bg-accent px-1.5 py-0.5 font-medium">@图片{r.slot}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 提示词(可编辑,失焦自动保存) */}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">
              {kind === "frames" ? "分镜图提示词" : "视频运动提示词"} · 自动保存
            </p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => void save()}
              rows={kind === "frames" ? 6 : 12}
              placeholder="先在脚本工作台阶段3 合成提示词"
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-relaxed text-ink outline-none focus:border-foreground"
            />
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            {kind === "videos" ? `Seedance 参考图生视频 · ${shot.duration ?? 5}s · 16:9` : "GPT Image 2 · 16:9"}
          </span>
          <button
            onClick={onGenerate}
            disabled={busy || !text.trim()}
            className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? "生成中…" : url ? `重新生成${label}` : `生成${label}`}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

/* ── 资产组:展示资产设定图,连到脚本节点 ── */

function AssetGroupInner({ data, selected }: NodeProps) {
  const d = (data ?? {}) as GroupData
  const { record } = useStoryboard(d.scriptNodeId)
  const assets = record?.assets ?? []

  return (
    <div className="relative w-[440px]">
      <div
        className={cn(
          "flex w-full cursor-grab flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
          <Images className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-xs font-medium text-ink">{d.title || "资产组"}</span>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {assets.filter((a) => a.imageUrl).length}/{assets.length}
          </span>
        </div>
        <div className="nowheel max-h-[560px] space-y-2 overflow-y-auto p-2">
          {assets.length === 0 && <p className="py-8 text-center text-xs text-muted-foreground/60">脚本节点还没有资产</p>}
          {assets.map((a) => (
            <div key={a.id} className="overflow-hidden rounded-lg border border-border bg-background">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                <span className="text-xs font-medium text-ink">{a.name}</span>
                <span className="text-[10px] text-muted-foreground">
                  {a.kind === "character" ? "角色" : a.kind === "scene" ? "场景" : "道具"}
                </span>
              </div>
              {a.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.imageUrl} alt={a.name} className="aspect-video w-full object-cover" />
              ) : (
                <div className="flex aspect-video items-center justify-center">
                  <span className="text-[10px] text-muted-foreground/50">未生成设定图(去工作台阶段2)</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* 资产组是输入方:只出(右侧圆球连去脚本节点),不进 */}
      <NodePorts input={false} />
    </div>
  )
}
export const AssetGroupNode = memo(AssetGroupInner)
