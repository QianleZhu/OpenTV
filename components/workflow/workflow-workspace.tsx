"use client"

// 工作流工作台 —— 对话驱动的渐进式布局(v0 的模式):
//
//   这一集还是空的  →  只有对话,居中放大(先聊,聊成熟才开工)
//   有内容 / 制作中 →  对话缩到左栏,中间视频预览,右栏节目设定
//
// ## 两个层次的状态,别混
//   · 节目设定(show):画幅/风格/音色/角色库 —— **整档节目共享**,改它影响所有集
//   · 这一集的文档(doc):幕和字幕 —— 只影响当前集
// 两者分开保存(PATCH /show vs PUT /episodes/[id]),语义完全不同。
//
// 中间的预览消费的是**编译后的时间轴(L2)**,不直接读类型相关的文档结构 ——
// 所以「一图配多句」只是当前类型的形状,换类型(比如 Seedance 片段)预览照常工作。
import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { UIMessage } from "ai"
import {
  ArrowLeft,
  Check,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  TriangleAlert,
} from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import type { Character, Scene, ShowSettings, VideoDoc } from "@/lib/video-dsl/schema"
import { EpisodeList, type EpisodeSummaryView } from "./episode-list"
import { WorkflowAgentPanel } from "./workflow-agent-panel"
import { VideoPreview } from "./video-preview"
import { ShowSettingsPanel } from "./show-settings-panel"

type SaveState = "idle" | "saving" | "saved" | "conflict" | "error"

/// 自动保存的防抖窗口。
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
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null)
  const [leftOpen, setLeftOpen] = useState(true)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  /// 管线(制作/重配)在跑:服务端是唯一写者,客户端让出自动保存,也禁止切集
  const [busy, setBusy] = useState(false)

  const versionRef = useRef<string | null>(episode.updatedAt)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirtyRef = useRef(false)

  // 切集是 server 重渲(?ep= 变了)但组件被复用 —— 必须显式重置本地状态,
  // 否则上一集的内容会被当成这一集的改动写进去。
  const epIdRef = useRef(episode.id)
  useEffect(() => {
    if (epIdRef.current === episode.id) return
    epIdRef.current = episode.id
    setDoc(episode.doc)
    setSelectedSceneId(null)
    versionRef.current = episode.updatedAt
    dirtyRef.current = false
    setSaveState("idle")
  }, [episode])

  /* ── 保存这一集 ── */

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

  // 防抖自动保存。管线期间让出写权(服务端是唯一写者),否则 baseVersion 过期 409 刷屏。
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
      setShow({ ...show, ...patch }) // 乐观:改画幅要立刻看到预览变化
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
        setShow(before)
        toast("节目设定没保存上", "error", {
          description: e instanceof Error ? e.message : "请稍后重试",
        })
      }
    },
    [projectId, show, toast],
  )

  /* ── 管线回填(全部函数式 setState:多个事件几乎同时到,闭包旧值会互相覆盖)── */

  const applyScenes = useCallback((scenes: Scene[]) => {
    setDoc((prev) => ({ ...prev, scenes }))
  }, [])

  const applySceneImage = useCallback((sceneId: string, url: string) => {
    setDoc((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, imageUrl: url } : s)),
    }))
  }, [])

  const applyLineAudio = useCallback(
    (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => {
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

  // 角色库是节目级的:管线抽到的角色写回 show(服务端已同步落库)
  const applyCharacters = useCallback((characters: Character[]) => {
    setShow((prev) => ({ ...prev, characters }))
  }, [])

  const applyCharacterSheet = useCallback((characterId: string, url: string) => {
    setShow((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === characterId ? { ...c, sheetUrl: url } : c)),
    }))
  }, [])

  // Agent 的「应用这版剧本」走的是本地修改路径(要触发自动保存)
  const applyProposal = useCallback((scenes: Scene[]) => {
    dirtyRef.current = true
    setDoc((prev) => ({ ...prev, scenes }))
  }, [])

  const acceptVersion = useCallback((version: string) => {
    versionRef.current = version
    setSaveState("saved")
  }, [])

  const handleBusy = useCallback(
    (running: boolean) => {
      setBusy(running)
      if (!running) {
        // 管线期间的改动都是服务端写的,已在库里 —— 客户端不该再存一次
        dirtyRef.current = false
        router.refresh() // 集列表的进度(幕数/图/配音)变了
      }
    },
    [router],
  )

  // v0 式渐进布局:空集 → 只有对话;有内容/制作中 → 三栏
  const hasContent = doc.scenes.length > 0 || busy

  const agentPanel = (
    <WorkflowAgentPanel
      // 换集时整个面板重建(useChat 状态、制作状态都不该跨集残留)
      key={episode.id}
      projectId={projectId}
      episodeId={episode.id}
      initialMessages={initialMessages}
      onApplyScenes={busy ? applyScenes : applyProposal}
      onSceneImage={applySceneImage}
      onCharacters={applyCharacters}
      onCharacterSheet={applyCharacterSheet}
      onLineAudio={applyLineAudio}
      onSaved={acceptVersion}
      onRunningChange={handleBusy}
    />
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
        {hasContent && (
          <button
            onClick={() => setLeftOpen((v) => !v)}
            aria-label={leftOpen ? "收起左栏" : "展开左栏"}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            {leftOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>
        )}
        <span className="truncate text-sm font-medium text-ink">{projectName}</span>
        <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          节目 · {episodes.length} 集
        </span>
        <span className="truncate text-xs text-muted-foreground">第 {episode.order} 集</span>
        <SaveBadge state={saveState} />
      </header>

      {hasContent ? (
        /* 有内容:左对话 / 中预览 / 右设定 */
        <div className="flex min-h-0 flex-1">
          {leftOpen && (
            <aside className="flex w-[360px] shrink-0 flex-col border-r border-border bg-card">
              <EpisodeList
                projectId={projectId}
                episodes={episodes}
                currentId={episode.id}
                busy={busy}
              />
              <div className="min-h-0 flex-1">{agentPanel}</div>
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

          <aside className="w-[300px] shrink-0 border-l border-border bg-card">
            <ShowSettingsPanel
              projectId={projectId}
              episodeId={episode.id}
              doc={doc}
              show={show}
              onDocChange={updateDoc}
              onShowChange={updateShow}
              onLineAudio={applyLineAudio}
              onSaved={acceptVersion}
              onRunningChange={handleBusy}
            />
          </aside>
        </div>
      ) : (
        /* 空集:对话就是全部 —— 聊成熟了它开工,画面出来后自动切到分栏 */
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-border bg-card">
            <EpisodeList
              projectId={projectId}
              episodes={episodes}
              currentId={episode.id}
              busy={busy}
            />
            <div className="flex-1" />
          </aside>
          <main className="flex min-w-0 flex-1 justify-center">
            <div className="flex w-full max-w-2xl flex-col border-x border-border">{agentPanel}</div>
          </main>
        </div>
      )}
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
    <span className={cn("ml-auto flex shrink-0 items-center gap-1 text-[11px]", map.cls)}>
      {map.icon}
      {map.text}
    </span>
  )
}
