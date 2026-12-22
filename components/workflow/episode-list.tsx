"use client"

// 集列表 = 会话列表。
//
// 「切换会话就是切换集数」—— 所以这里没有「会话」这个词,只有集。画布侧当年砍掉过
// 「一个项目多个会话线程」的模型(导航成本高、没人真去切),这里避开同一个坑:
// 用户本来就在切集,会话跟着走,导航成本为零。
import { askAction } from "@/components/ui/action-dialog"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { Check, ImageIcon, Loader2, Plus, Trash2, Volume2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"

export interface EpisodeSummaryView {
  id: string
  order: number
  title: string
  sceneCount: number
  lineCount: number
  imageCount: number
  hasAudio: boolean
}

// 切集前允许当前工作区完成待保存的剪辑。
export function EpisodeList({
  projectId,
  episodes,
  currentId,
  busy,
  beforeChange,
}: {
  projectId: string
  episodes: EpisodeSummaryView[]
  currentId: string
  /// 生成/配音进行中:此时切集会把正在写的那一集丢在后台,先禁用
  busy: boolean
  beforeChange?: () => Promise<boolean>
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, startTransition] = useTransition()
  const [creating, setCreating] = useState(false)

  // 确认当前集已保存后再切换 URL。
  async function open(id: string) {
    if (id === currentId || busy) return
    if (beforeChange && !await beforeChange()) return
    // 用 URL 携带当前集 —— 刷新/分享/前进后退都能回到同一集
    startTransition(() => router.push(`/workflow/${projectId}?ep=${id}`))
  }

  // 新建前先保存当前集，避免创建成功后丢失未保存的编辑。
  async function addEpisode() {
    if (creating || busy) return
    setCreating(true)
    try {
      if (beforeChange && !await beforeChange()) return
      const res = await fetch(`/api/projects/${projectId}/episodes`, { method: "POST" })
      const data = (await res.json().catch(() => ({}))) as {
        episode?: { id: string }
        error?: string
      }
      if (!res.ok || !data.episode) throw new Error(data.error ?? `HTTP ${res.status}`)
      router.push(`/workflow/${projectId}?ep=${data.episode.id}`)
    } catch (e) {
      toast("新建失败", "error", { description: e instanceof Error ? e.message : "请稍后重试" })
    } finally {
      setCreating(false)
    }
  }

  // 删除集前完成现有稿件的保存。
  async function remove(id: string, title: string) {
    if (busy) return
    if (episodes.length <= 1) {
      toast("至少要留一集", "error", { description: "整档节目不能一集都没有" })
      return
    }
    if (!await askAction(`删除「${title}」?这一集的剧本、插画和配音都会一起没掉,不能撤销。`)) {
      return
    }
    try {
      if (beforeChange && !await beforeChange()) return
      const res = await fetch(`/api/projects/${projectId}/episodes/${id}`, { method: "DELETE" })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const next = episodes.find((e) => e.id !== id)
      router.push(`/workflow/${projectId}${next ? `?ep=${next.id}` : ""}`)
      router.refresh()
    } catch (e) {
      toast("删除失败", "error", { description: e instanceof Error ? e.message : "请稍后重试" })
    }
  }

  return (
    <div className="flex min-h-0 flex-col border-b border-border">
      <div className="flex items-center justify-between px-4 pb-1.5 pt-3">
        <span className="text-xs font-semibold tracking-tight text-ink">
          集 · {episodes.length}
        </span>
        <button
          onClick={() => void addEpisode()}
          disabled={creating || busy}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:opacity-40"
        >
          {creating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          新一集
        </button>
      </div>

      <ul className="max-h-56 min-h-0 space-y-0.5 overflow-y-auto px-2 pb-2">
        {episodes.map((e) => {
          const active = e.id === currentId
          const complete = e.sceneCount > 0 && e.imageCount >= e.sceneCount && e.hasAudio
          return (
            <li key={e.id}>
              <div
                className={cn(
                  "group flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors",
                  active
                    ? "border-vermilion/50 bg-vermilion/[0.06]"
                    : "border-transparent hover:border-border hover:bg-accent/50",
                  busy && !active && "opacity-50",
                )}
              >
                <button
                  onClick={() => open(e.id)}
                  disabled={busy}
                  className="min-w-0 flex-1 text-left disabled:cursor-not-allowed"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {String(e.order).padStart(2, "0")}
                    </span>
                    <span
                      className={cn(
                        "truncate text-xs",
                        active ? "font-medium text-vermilion" : "text-ink",
                      )}
                    >
                      {e.title}
                    </span>
                    {pending && active && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                  </div>
                  {/* 进度一眼可见:多少幕、图齐没齐、配没配音 */}
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                    {e.sceneCount === 0 ? (
                      <span>空</span>
                    ) : (
                      <>
                        <span>{e.sceneCount} 幕 / {e.lineCount} 句</span>
                        <span className="inline-flex items-center gap-0.5">
                          <ImageIcon className="h-2.5 w-2.5" />
                          {e.imageCount}/{e.sceneCount}
                        </span>
                        {e.hasAudio && <Volume2 className="h-2.5 w-2.5 text-sage" />}
                        {complete && <Check className="h-2.5 w-2.5 text-sage" />}
                      </>
                    )}
                  </div>
                </button>
                <button
                  onClick={() => void remove(e.id, e.title)}
                  aria-label="删除这一集"
                  title="删除这一集"
                  disabled={busy}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-colors hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 disabled:opacity-0"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
