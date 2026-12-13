"use client"

// 资产库弹窗:左下角「资产库」按钮打开;头顶 tab 切图片/视频/音频;
// 拉 GET /api/projects/[id]/assets(保存到我的资产 / 上传 落库的产物)。
// 点资产卡「加入画布」→ 在画布建对应展示节点(uploaded 语义,不带生成 composer)。

import { useCallback, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Image as ImageIcon, Loader2, Music, Plus, Video, X } from "lucide-react"
import { cn } from "@/lib/utils"

type AssetItem = { id: string; kind: string; url: string | null; source: string; createdAt: string; meta?: { name?: string } }
type Tab = "image" | "video" | "audio"
const TABS: { key: Tab; label: string; icon: typeof ImageIcon }[] = [
  { key: "image", label: "图片", icon: ImageIcon },
  { key: "video", label: "视频", icon: Video },
  { key: "audio", label: "音频", icon: Music },
]

// 画布与剪辑工作区共用素材选择；剪辑读取素材类型决定可落入的轨道。
export function AssetLibrary({
  projectId,
  onClose,
  onAdd,
  pick,
  workspace = false,
}: {
  projectId: string
  onClose: () => void
  /// 把某资产加入画布(建对应展示节点)
  onAdd: (item: { kind: string; url: string }) => void
  /// 「挑一张用」模式(如剧本节点第 2 步给某个资产选定妆图)。
  /// 传了就只显示 kind 允许的页签、按钮文案换成 label,点了回调后自己关闭。
  /// 复用同一个库而不是另写一个选择器 —— 两套的话筛选/分页/空态迟早会长歪
  pick?: { kinds: Tab[]; label: string; onPick: (url: string, item: AssetItem) => void }
  workspace?: boolean
}) {
  const [items, setItems] = useState<AssetItem[] | null>(null)
  const [tab, setTab] = useState<Tab>(pick?.kinds[0] ?? "image")

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}/assets${workspace ? "?scope=workspace" : ""}`, { cache: "no-store" })
      const j = (await res.json().catch(() => null)) as { items?: AssetItem[] } | null
      setItems(j?.items ?? [])
    } catch {
      setItems([])
    }
  }, [projectId, workspace])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载(避免 effect 内同步 setState)
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener("keydown", onKey)
    }
  }, [load, onClose])

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { image: 0, video: 0, audio: 0 }
    for (const it of items ?? []) if (it.kind in c) c[it.kind as Tab]++
    return c
  }, [items])
  const shown = (items ?? []).filter((it) => it.kind === tab && it.url)

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-foreground/20 p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">{pick ? "从资产库选择" : "资产库"}</span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* tab */}
        <div className="flex shrink-0 items-center gap-1 border-b border-border px-4 py-2">
          {(pick ? TABS.filter((t) => pick.kinds.includes(t.key)) : TABS).map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors",
                tab === t.key ? "bg-accent font-medium text-ink" : "text-muted-foreground hover:text-ink",
              )}
            >
              <t.icon className="h-4 w-4" />
              {t.label}
              <span className="text-xs text-muted-foreground">{counts[t.key]}</span>
            </button>
          ))}
        </div>

        {/* 内容 */}
        <div className="min-h-0 flex-1 overflow-auto p-4">
          {items === null ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : shown.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground/60">
              {(() => {
                const Icon = TABS.find((t) => t.key === tab)!.icon
                return <Icon className="h-8 w-8" />
              })()}
              <p className="text-sm">还没有{TABS.find((t) => t.key === tab)!.label}资产</p>
              <p className="text-xs">在节点右键「保存到我的资产」即可收藏到这里</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {shown.map((it) => (
                <div
                  key={it.id}
                  className="group relative overflow-hidden rounded-xl border border-border bg-background transition-colors hover:border-foreground/30"
                >
                  <div className="flex aspect-video items-center justify-center overflow-hidden bg-background">
                    {it.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.url!} alt="" className="h-full w-full object-cover" />
                    ) : it.kind === "video" ? (
                      <video src={it.url!} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    ) : (
                      <Music className="h-8 w-8 text-muted-foreground/40" />
                    )}
                  </div>
                  {it.kind === "audio" && !pick && <audio src={it.url!} controls className="w-full p-1.5" />}
                  {typeof it.meta?.name === "string" && <p className="truncate px-2 py-1 text-xs text-muted-foreground">{it.meta.name}</p>}
                  {/* 悬停:加入画布 / 选它 */}
                  <button
                    onClick={() => {
                      if (pick) {
                        pick.onPick(it.url!, it)
                        onClose() // 选完就走,不用再点一次关闭
                        return
                      }
                      onAdd({ kind: it.kind, url: it.url! })
                    }}
                    className="absolute right-2 top-2 flex items-center gap-1 rounded-lg bg-foreground/60 px-2 py-1 text-xs text-paper opacity-0 backdrop-blur-sm transition-opacity hover:bg-foreground/80 group-hover:opacity-100"
                  >
                    <Plus className="h-3 w-3" />
                    {pick?.label ?? "加入画布"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
