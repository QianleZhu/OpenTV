"use client"

// 工作流工作台:左 集列表 + Agent / 中 视频预览 / 右 幕编辑 + 节目设定。
//
// ## 两个层次的状态,别混
//   · 节目设定(show):画幅/风格/音色/角色库 —— **整档节目共享**,改它影响所有集
//   · 这一集的文档(doc):幕和字幕 —— 只影响当前集
// 两者分开保存(PATCH /show vs PUT /episodes/[id]),因为语义完全不同。
//
// 文档状态仍是唯一事实源:Agent 提议、人手改、管线回填,三条路都汇到同一个 setDoc。
import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { UIMessage } from "ai"
import { ArrowLeft, Check, Loader2, PanelLeftClose, PanelLeftOpen, TriangleAlert } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import type { Character, Scene, ShowSettings, VideoDoc } from "@/lib/video-dsl/schema"
import { EpisodeList, type EpisodeSummaryView } from "./episode-list"
import { WorkflowAgentPanel } from "./workflow-agent-panel"
import { VideoPreview } from "./video-preview"
import { SceneEditor } from "./scene-editor"

type SaveState = "idle" | "saving" | "saved" | "conflict" | "error"

/// 自动保存的防抖窗口。拖时长滑块会连续触发,不防抖会打爆接口。
const SAVE_DEBOUNCE_MS = 900

export interface EpisodeView extends EpisodeSummaryView {
  doc: VideoDoc
  updatedAt: string
}

export function WorkflowWorkspace({
  projectId,
  projectName,
  show: initialShow,
  episodes,
  episode,
  initialMessages,
}: {
  projectId: string
  projectName: string
  show: ShowSettings
  episodes: EpisodeSummaryView[]
  episode: EpisodeView
  initialMessages: UIMessage[]
}) {
  const router = useRouter()
  const toast = useToast()

  const [doc, setDoc] = useState<VideoDoc>(episode.doc)
  const [show, setShow] = useState<ShowSettings>(initialShow)
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    episode.doc.scenes[0]?.id ?? null,
  )
  const [agentOpen, setAgentOpen] = useState(true)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  /// 生成/配音管线在跑。此时服务端是唯一写者:客户端让出自动保存,也禁止切集。
  const [busy, setBusy] = useState(false)

  const versionRef = useRef<string | null>(episode.updatedAt)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirtyRef = useRef(false)

  // 切集是 server 重渲(URL 的 ?ep= 变了),但组件会被复用 —— 必须显式重置本地状态,
  // 否则上一集的内容会被当成这一集的改动写进去。
  const epIdRef = useRef(episode.id)
  useEffect(() => {
    if (epIdRef.current === episode.id) return
    epIdRef.current = episode.id
    setDoc(episode.doc)
    setSelectedSceneId(episode.doc.scenes[0]?.id ?? null)
    versionRef.current = episode.updatedAt
    dirtyRef.current = false
    setSaveState("idle")
  }, [episode])

  /* ── 保存这一集的文档 ── */

  const save = useCallback(
    async (next: VideoDoc) => {
      setSaveState("saving")
      try {
        const res = await fetch(`/api/projects/${projectId}/episodes/${episode.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doc: next, baseVersion: versionRef.current }),
        })
        const data = (await res.json().catch(() => ({}))) as { version?: string; error?: string }
        if (res.status === 409) {
          setSaveState("conflict")
          toast("这一集在别处被修改了", "error", {
            description: "刷新拿到最新版本再重做这次修改 —— 避免把别处的改动整份盖掉。",
          })
          return
        }
        if (!res.ok) {
          setSaveState("error")
          toast("保存失败", "error", { description: data.error ?? `HTTP ${res.status}` })
          return
        }
        versionRef.current = data.version ?? versionRef.current
        setSaveState("saved")
      } catch {
        setSaveState("error")
        toast("保存失败", "error", { description: "网络异常,改动仍在本页。" })
      }
    },
    [projectId, episode.id, toast],
  )

  // 防抖自动保存。生成期间必须让出写权:那时服务端管线是唯一写者,
  // 两边同时写会因 baseVersion 过期而 409 刷屏(实测踩过)。
  useEffect(() => {
    if (!dirtyRef.current || busy) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => void save(doc), SAVE_DEBOUNCE_MS)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [doc, save, busy])

  const updateDoc = useCallback((next: VideoDoc) => {
    dirtyRef.current = true
    setDoc(next)
  }, [])

  /* ── 节目设定(整档共享,单独保存)── */

  const updateShow = useCallback(
    async (patch: Partial<ShowSettings>) => {
      const before = show
      setShow({ ...show, ...patch }) // 乐观更新:改画幅要立刻看到预览变化
      try {
        const res = await fetch(`/api/projects/${projectId}/show`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        })
        const data = (await res.json().catch(() => ({}))) as { show?: ShowSettings; error?: string }
        if (!res.ok || !data.show) throw new Error(data.error ?? `HTTP ${res.status}`)
        setShow(data.show)
      } catch (e) {
        setShow(before) // 回滚,别让界面显示一个没存上的设定
        toast("节目设定没保存上", "error", {
          description: e instanceof Error ? e.message : "请稍后重试",
        })
      }
    },
    [projectId, show, toast],
  )

  /* ── 管线回填 ── */

  const applyScenes = useCallback((scenes: Scene[]) => {
    dirtyRef.current = true
    setDoc((prev) => ({ ...prev, scenes }))
    setSelectedSceneId(scenes[0]?.id ?? null)
  }, [])

  // 逐张/逐句回填都用函数式 setState:多个几乎同时到,闭包里的旧 doc 会覆盖前一个
  const applySceneImage = useCallback((sceneId: string, url: string) => {
    dirtyRef.current = true
    setDoc((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, imageUrl: url } : s)),
    }))
  }, [])

  const applyLineAudio = useCallback(
    (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => {
      dirtyRef.current = true
      setDoc((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === sceneId
            ? {
                ...s,
                lines: s.lines.map((l) => (l.id === lineId ? { ...l, audioUrl, durationSec } : l)),
              }
            : s,
        ),
      }))
    },
    [],
  )

  // 角色库是**节目级**的:管线抽到的角色写回 show(服务端已同步落库),
  // 下一集直接复用同一张定妆图 —— 这是跨集形象一致的关键。
  const applyCharacters = useCallback((characters: Character[]) => {
    setShow((prev) => ({ ...prev, characters }))
  }, [])

  const applyCharacterSheet = useCallback((characterId: string, url: string) => {
    setShow((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === characterId ? { ...c, sheetUrl: url } : c)),
    }))
  }, [])

  const acceptVersion = useCallback((version: string) => {
    versionRef.current = version
    setSaveState("saved")
  }, [])

  const handleBusy = useCallback(
    (running: boolean) => {
      setBusy(running)
      if (!running) {
        // 管线期间的改动都是服务端写的,已经在库里 —— 客户端不该再存一次
        dirtyRef.current = false
        // 刷新集列表:幕数 / 出图进度 / 配音状态都变了
        router.refresh()
      }
    },
    [router],
  )

  return (
    <div className="flex h-dvh flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <Link
          href="/workspace"
          aria-label="返回工作台"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="h-4 w-px bg-border" />
        <button
          onClick={() => setAgentOpen((v) => !v)}
          aria-label={agentOpen ? "收起左栏" : "展开左栏"}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          {agentOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
        </button>
        <span className="truncate text-sm font-medium text-ink">{projectName}</span>
        <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          节目 · {episodes.length} 集
        </span>
        <span className="truncate text-xs text-muted-foreground">
          正在编辑:第 {episode.order} 集
        </span>
        <SaveBadge state={saveState} />
      </header>

      <div className="flex min-h-0 flex-1">
        {agentOpen && (
          <aside className="flex w-[340px] shrink-0 flex-col border-r border-border bg-card">
            {/* 集列表 = 会话列表:切集就是切会话,不另做一层 session 概念 */}
            <EpisodeList
              projectId={projectId}
              episodes={episodes}
              currentId={episode.id}
              busy={busy}
            />
            <WorkflowAgentPanel
              projectId={projectId}
              episodeId={episode.id}
              doc={doc}
              show={show}
              initialMessages={initialMessages}
              onApplyScenes={applyScenes}
              onSceneImage={applySceneImage}
              onCharacters={applyCharacters}
              onCharacterSheet={applyCharacterSheet}
              onLineAudio={applyLineAudio}
              onShowChange={updateShow}
              onSaved={acceptVersion}
              onRunningChange={handleBusy}
            />
          </aside>
        )}

        <main className="min-w-0 flex-1 p-4">
          <VideoPreview
            doc={doc}
            show={show}
            selectedSceneId={selectedSceneId}
            onSelectScene={setSelectedSceneId}
          />
        </main>

        <aside className="w-[340px] shrink-0 border-l border-border bg-card">
          <SceneEditor
            doc={doc}
            show={show}
            selectedSceneId={selectedSceneId}
            onSelectScene={setSelectedSceneId}
            onChange={updateDoc}
            onShowChange={updateShow}
          />
        </aside>
      </div>
    </div>
  )
}

function SaveBadge({ state }: { state: SaveState }) {
  if (state === "idle") return null
  const map = {
    saving: { icon: <Loader2 className="h-3 w-3 animate-spin" />, text: "保存中", cls: "text-muted-foreground" },
    saved: { icon: <Check className="h-3 w-3" />, text: "已保存", cls: "text-sage" },
    conflict: { icon: <TriangleAlert className="h-3 w-3" />, text: "版本冲突", cls: "text-destructive" },
    error: { icon: <TriangleAlert className="h-3 w-3" />, text: "保存失败", cls: "text-destructive" },
  }[state]
  return (
    <span className={cn("ml-auto shrink-0 flex items-center gap-1 text-[11px]", map.cls)}>
      {map.icon}
      {map.text}
    </span>
  )
}
