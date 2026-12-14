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
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { Character, Scene, ShowSettings, VideoDoc } from "@/lib/video-dsl/schema"
import { EpisodeList, type EpisodeSummaryView } from "./episode-list"
import { WorkflowAgentPanel } from "./workflow-agent-panel"
import { VideoPreview } from "./video-preview"
import { ShowSettingsPanel } from "./show-settings-panel"
import { ExportButton } from "./export-button"
import { TimelineEditor } from "./timeline-editor"
import { useEditSession } from "./use-edit-session"
import { EditExport } from "./edit-export"
import type { CandidateRequest, EditCandidate } from "@/lib/workflow/edit-candidate"
import { applyVoice, type VoiceLine } from "@/lib/workflow/voice-lines"

type TaskView = {
  id: string
  taskType: string
  status: string
  targetId?: string
  result?: { candidates?: EditCandidate[] }
  error?: string
}
type SaveState = "idle" | "saving" | "saved" | "conflict" | "error"

/// 自动保存的防抖窗口。
const SAVE_DEBOUNCE_MS = 900

export interface EpisodeView extends EpisodeSummaryView {
  doc: VideoDoc
  updatedAt: string
}

// 按单集挂载生成稿、制作对话和剪辑工作区。
export function WorkflowWorkspace({
  projectId,
  projectName,
  show: initialShow,
  episodes,
  episode,
  initialMessages,
  hasEdit,
}: {
  projectId: string
  projectName: string
  show: ShowSettings
  episodes: EpisodeSummaryView[]
  episode: EpisodeView
  initialMessages: UIMessage[]
  hasEdit: boolean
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
  const [opening, setOpening] = useState(false)
  const [hasOpened, setHasOpened] = useState(hasEdit)
  const [assetMount, setAssetMount] = useState<HTMLDivElement | null>(null)
  const [selectedClipId, setSelectedClipId] = useState<string>()
  // 候选按任务独立保存，乱序完成时也能从历史任务重新打开。
  const [jobs, setJobs] = useState<Record<string, TaskView>>({})
  const [candidate, setCandidate] = useState<EditCandidate[] | null>(null)
  const taskBase = `/api/projects/${projectId}/episodes/${episode.id}/tasks`
  useEffect(() => {
    const stream = new EventSource(taskBase + "/events")
    stream.onmessage = event => {
      const task = JSON.parse(event.data) as TaskView
      setJobs(previous => ({ ...previous, [task.id]: task }))
    }
    return () => stream.close()
  }, [taskBase])
  const editing = useEditSession(projectId, episode.id)
  const dirtyEpoch = useRef(0)

  const versionRef = useRef<string | null>(episode.updatedAt)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirtyRef = useRef(false)

  /* ── 保存这一集 ── */

  const save = useCallback(
    async (next: VideoDoc) => {
      const epoch = dirtyEpoch.current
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
          return false
        }
        if (!res.ok) {
          setSaveState("error")
          toast("保存失败", "error", { description: data.error ?? `HTTP ${res.status}` })
          return false
        }
        versionRef.current = data.version ?? versionRef.current
        if (epoch === dirtyEpoch.current) dirtyRef.current = false
        setSaveState("saved")
        return true
      } catch {
        setSaveState("error")
        toast("保存失败", "error", { description: "网络异常,改动仍在本页。" })
        return false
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
    dirtyEpoch.current++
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

  // 配音进度更新初稿，已经保存的剪辑只在用户确认素材替换后更新。
  const applyLineVoice = useCallback((voice: VoiceLine) => {
    setDoc((prev) => ({ ...prev, scenes: applyVoice(prev.scenes, voice) }))
  }, [])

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
    dirtyEpoch.current++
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
  const hasContent = doc.scenes.length > 0 || busy || !!editing.edit || hasOpened

  // 初次铺轨以已保存的生成稿为起点。
  async function openTimeline() {
    setOpening(true)
    try {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (dirtyRef.current && !await save(doc)) return
      await editing.open()
      setSelectedClipId(undefined)
      setCandidate(null)
      setHasOpened(true)
    } catch (error) {
      toast(error instanceof Error ? error.message : "无法打开剪辑稿", "error")
    } finally {
      setOpening(false)
    }
  }

  // 切集和返回项目列表共用待保存判断。
  async function beforeChange() {
    if (editing.edit && await editing.flush() === null) return false
    if (timerRef.current) clearTimeout(timerRef.current)
    return !dirtyRef.current || await save(doc)
  }

  // 生成候选后送入预览，点击确认时才更新剪辑稿。
  async function generateCandidate(request: CandidateRequest) {
    if (await editing.flush() === null) return false
    // 只等待受理，后续结果由当前集的订阅接收。
    const inputs = request.subtitleIds?.map(clipId => ({ clipId, prompt: "字幕原文", audioTrack: "voice" })) ?? [request]
    try {
      for (const input of inputs) {
        const response = await fetch(`/api/projects/${projectId}/episodes/${episode.id}/edit/candidate`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
        })
        if (!response.ok) throw new Error((await response.json()).error)
      }
      toast("已提交，生成后可在任务列表打开候选", "success")
      return true
    } catch (error) {
      toast(error instanceof Error ? error.message : "无法提交候选", "error")
      return false
    }
  }

  const settings = <ShowSettingsPanel projectId={projectId} episodeId={episode.id} doc={doc} show={show}
    onDocChange={updateDoc} onShowChange={updateShow} />

  const agentPanel = (
    <><div className="max-h-40 overflow-auto text-xs">
      {Object.values(jobs).map(job => <div key={job.id} className="flex items-center gap-2 p-2">
        {job.taskType} · {job.error ?? job.status}
        {job.result?.candidates && <Button size="xs" onClick={() => setCandidate(job.result!.candidates!)}>打开候选</Button>}
      </div>)}
    </div><WorkflowAgentPanel
      // 换集时整个面板重建(useChat 状态、制作状态都不该跨集残留)
      key={episode.id}
      projectId={projectId}
      episodeId={episode.id}
      initialMessages={initialMessages}
      onApplyScenes={applyScenes}
      onApplyProposal={applyProposal}
      onVoice={applyLineVoice}
      onSceneImage={applySceneImage}
      onCharacters={applyCharacters}
      onCharacterSheet={applyCharacterSheet}
      onSaved={acceptVersion}
      onRunningChange={handleBusy}
      selectedClipId={editing.edit ? selectedClipId : undefined}
      beforeTargetedChat={async () => await editing.flush() !== null}
      onCandidate={editing.edit ? generateCandidate : undefined}
    /></>
  )

  return (
    <div className="flex h-dvh flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <Link
          href="/workspace"
          onNavigate={(event) => {
            event.preventDefault()
            void beforeChange().then((ok) => { if (ok) router.push("/workspace") })
          }}
          aria-label="返回工作台"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="h-4 w-px bg-border" />
        {hasContent && (
          <Button size="icon-sm" variant="ghost"
            onClick={() => setLeftOpen((v) => !v)}
            aria-label={leftOpen ? "收起左栏" : "展开左栏"}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            {leftOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </Button>
        )}
        <span className="truncate text-sm font-medium text-ink">{projectName}</span>
        <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          节目 · {episodes.length} 集
        </span>
        <span className="truncate text-xs text-muted-foreground">第 {episode.order} 集</span>
        {!editing.edit && doc.scenes.length > 0 && (
          <ExportButton
            projectId={projectId}
            episodeId={episode.id}
            filename={doc.title || `第${episode.order}集`}
            className="ml-auto shrink-0"
          />
        )}
        {editing.edit ? (
          <div className="ml-auto flex items-center gap-2">
            <span role="status" className="text-xs text-muted-foreground" title={editing.message}>
              {{ saved: "已保存", pending: "待保存", saving: "保存中", error: "保存失败", conflict: "版本冲突，改动保留在本页" }[editing.status]}
            </span>
            {editing.status === "error" && <Button size="sm" variant="outline" onClick={() => void editing.flush()}>重试保存</Button>}
            <EditExport projectId={projectId} episodeId={episode.id} withSavedSnapshot={editing.withSavedSnapshot} />
            <Button size="sm" variant="outline" onClick={() => void editing.close()}>返回初稿</Button>
          </div>
        ) : (
          <>
            <SaveBadge state={saveState} hasExport={doc.scenes.length > 0} />
            {(doc.scenes.length > 0 || hasOpened) && (
              <Button size="sm" disabled={opening || busy || saveState === "saving"} onClick={() => void openTimeline()}>
                {opening ? "打开中…" : "时间轴剪辑"}
              </Button>
            )}
          </>
        )}
      </header>

      {hasContent ? (
        /* 有内容:左对话 / 中预览 / 右设定 */
        <div className="flex min-h-0 flex-1">
            <aside className={cn("w-[clamp(232px,23vw,360px)] shrink-0 flex-col border-r border-border bg-card", leftOpen ? "flex" : "hidden")}>
              <EpisodeList
                projectId={projectId}
                episodes={episodes}
                currentId={episode.id}
                busy={busy || opening || saveState === "saving"}
                beforeChange={beforeChange}
              />
              {editing.edit && <div ref={setAssetMount} className="border-b border-border p-2" />}
              <div className="min-h-0 flex-1">{agentPanel}</div>
            </aside>

          {editing.edit ? (
            <TimelineEditor initialDoc={editing.edit.doc} settings={settings} onChange={editing.change}
              projectId={projectId} sourceDoc={doc} onSelectClip={setSelectedClipId} assetMount={leftOpen ? assetMount : null}
              agentCandidate={candidate} onClearCandidate={() => setCandidate(null)} />
          ) : <>
          <main className="min-w-0 flex-1 p-4">
            <VideoPreview
              doc={doc}
              show={show}
              selectedSceneId={selectedSceneId}
              onSelectScene={setSelectedSceneId}
            />
          </main>

          <aside className="w-[300px] shrink-0 border-l border-border bg-card">
            {settings}
          </aside>
          </>}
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
              beforeChange={beforeChange}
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

function SaveBadge({ state, hasExport }: { state: SaveState; hasExport?: boolean }) {
  if (state === "idle") return null
  const map = {
    saving: { icon: <Loader2 className="h-3 w-3 animate-spin" />, text: "保存中", cls: "text-muted-foreground" },
    saved: { icon: <Check className="h-3 w-3" />, text: "已保存", cls: "text-sage" },
    conflict: { icon: <TriangleAlert className="h-3 w-3" />, text: "版本冲突", cls: "text-destructive" },
    error: { icon: <TriangleAlert className="h-3 w-3" />, text: "保存失败", cls: "text-destructive" },
  }[state]
  return (
    <span className={cn("flex shrink-0 items-center gap-1 text-[11px]", !hasExport && "ml-auto", map.cls)}>
      {map.icon}
      {map.text}
    </span>
  )
}
