"use client"

// 工作流工作台:左 Agent 对话 / 右视频预览 + 段落编辑。
// 与画布形态平行的另一个全屏工作区(app/workflow/[projectId]),没有侧边栏。
//
// 文档状态是这里的唯一事实源:Agent 提议、人手改,两条路都汇到同一个 setDoc,
// 再走同一条保存路径(PUT,乐观锁)。见 docs/specs/2026-07-29-production-pipeline-design.md。
import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Check, Loader2, PanelLeftClose, PanelLeftOpen, TriangleAlert } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import type { Character, Scene, VideoDoc } from "@/lib/video-dsl/schema"
import { WorkflowAgentPanel } from "./workflow-agent-panel"
import { VideoPreview } from "./video-preview"
import { SceneEditor } from "./scene-editor"

type SaveState = "idle" | "saving" | "saved" | "conflict" | "error"

/// 自动保存的防抖窗口。拖时长滑块会连续触发,不防抖会打爆接口。
const SAVE_DEBOUNCE_MS = 900

export function WorkflowWorkspace({
  projectId,
  projectName,
  initialDoc,
  initialVersion,
}: {
  projectId: string
  projectName: string
  initialDoc: VideoDoc
  /// 加载时的 updatedAt,乐观锁的 baseVersion。文档还没存过时为 null。
  initialVersion: string | null
}) {
  const [doc, setDoc] = useState<VideoDoc>(initialDoc)
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    initialDoc.scenes[0]?.id ?? null,
  )
  const [agentOpen, setAgentOpen] = useState(true)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  /// 生成管线是否在跑。跑的时候服务端是唯一写者,客户端让出自动保存。
  const [generating, setGenerating] = useState(false)
  const toast = useToast()

  const versionRef = useRef(initialVersion)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 跳过首次:刚加载就保存一次是纯浪费,还会把 baseVersion 顶掉
  const dirtyRef = useRef(false)

  const save = useCallback(
    async (next: VideoDoc) => {
      setSaveState("saving")
      try {
        const res = await fetch(`/api/projects/${projectId}/workflow`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doc: next, baseVersion: versionRef.current }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          version?: string
          error?: string
        }
        if (res.status === 409) {
          // 别自动覆盖:另一处(另一个页签)已经改过了,让人自己决定
          setSaveState("conflict")
          toast("这个工作流在别处被修改了", "error", {
            description: "刷新页面拿到最新版本,再重做这次修改 —— 避免把别处的改动整份盖掉。",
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
        toast("保存失败", "error", { description: "网络异常,改动仍在本页,稍后会重试。" })
      }
    },
    [projectId, toast],
  )

  // 防抖自动保存。
  //
  // ⚠️ 生成期间必须让出写权:那时服务端管线是唯一写者(它每完成一步就存一次库),
  // 客户端如果也存,两边就在抢同一行 —— 而客户端的 baseVersion 停在页面加载那一刻,
  // 于是每次自动保存都必然 409(实测会刷屏)。管线结束后客户端再接管。
  useEffect(() => {
    if (!dirtyRef.current || generating) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => void save(doc), SAVE_DEBOUNCE_MS)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [doc, save, generating])

  const updateDoc = useCallback((next: VideoDoc) => {
    dirtyRef.current = true
    setDoc(next)
  }, [])

  // Agent 的提议落到这里 —— 和手动编辑完全同一条路径
  const applyScenes = useCallback(
    (scenes: Scene[]) => {
      dirtyRef.current = true
      setDoc((prev) => ({ ...prev, scenes }))
      setSelectedSceneId(scenes[0]?.id ?? null)
      toast("已应用 Agent 的提议", "success", { description: `${scenes.length} 段,右边可继续手改` })
    },
    [toast],
  )

  // 管线逐张回填配图。用函数式 setState:多张图可能几乎同时到,
  // 闭包里捕获的 doc 会是旧的,直接覆盖就会丢掉前一张。
  const applySceneImage = useCallback((sceneId: string, url: string) => {
    dirtyRef.current = true
    setDoc((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, imageUrl: url } : s)),
    }))
  }, [])

  // 角色表整体替换(抽角色那一步一次给全)
  const applyCharacters = useCallback((characters: Character[]) => {
    dirtyRef.current = true
    setDoc((prev) => ({ ...prev, characters }))
  }, [])

  // 逐句配音回填:带回实测时长,时间轴立刻按真实长度重排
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

  // 管线每存一次库就回传新版本号 —— 不接住的话客户端的 baseVersion 会一直是旧的,
  // 生成结束后第一次手改就 409。
  const acceptVersion = useCallback((version: string) => {
    versionRef.current = version
    setSaveState("saved")
  }, [])

  // 生成结束时把 dirty 清掉:那期间的所有改动都是服务端写的,已经在库里了,
  // 客户端不需要再存一次(存了反而是拿本地状态去覆盖服务端的权威版本)。
  const handleRunningChange = useCallback((running: boolean) => {
    setGenerating(running)
    if (!running) dirtyRef.current = false
  }, [])

  // 定妆图逐张回填。同样用函数式 setState:多张几乎同时到,闭包里的旧 doc 会覆盖前一张。
  const applyCharacterSheet = useCallback((characterId: string, url: string) => {
    dirtyRef.current = true
    setDoc((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === characterId ? { ...c, sheetUrl: url } : c)),
    }))
  }, [])

  return (
    <div className="flex h-dvh flex-col bg-paper">
      {/* 顶栏 */}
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
          aria-label={agentOpen ? "收起 Agent" : "展开 Agent"}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          {agentOpen ? (
            <PanelLeftClose className="h-4 w-4" />
          ) : (
            <PanelLeftOpen className="h-4 w-4" />
          )}
        </button>
        <span className="truncate text-sm font-medium text-ink">{projectName}</span>
        <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          工作流
        </span>
        <SaveBadge state={saveState} />
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 左:Agent */}
        {agentOpen && (
          <aside className="w-[340px] shrink-0 border-r border-border">
            <WorkflowAgentPanel
              projectId={projectId}
              doc={doc}
              onApplyScenes={applyScenes}
              onSceneImage={applySceneImage}
              onCharacters={applyCharacters}
              onCharacterSheet={applyCharacterSheet}
              onLineAudio={applyLineAudio}
              onSaved={acceptVersion}
              onRunningChange={handleRunningChange}
            />
          </aside>
        )}

        {/* 中:预览 */}
        <main className="min-w-0 flex-1 p-4">
          <VideoPreview
            doc={doc}
            selectedSceneId={selectedSceneId}
            onSelectScene={setSelectedSceneId}
          />
        </main>

        {/* 右:段落编辑 */}
        <aside className="w-[340px] shrink-0 border-l border-border bg-card">
          <SceneEditor
            doc={doc}
            selectedSceneId={selectedSceneId}
            onSelectScene={setSelectedSceneId}
            onChange={updateDoc}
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
    <span className={cn("ml-auto flex items-center gap-1 text-[11px]", map.cls)}>
      {map.icon}
      {map.text}
    </span>
  )
}
