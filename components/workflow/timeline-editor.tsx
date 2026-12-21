"use client"

// 剪辑区布局：预览和属性在时间轴上方，历史记录按完整操作提交。
import { useCallback, useEffect, useRef, useState, useImperativeHandle, useMemo, type ReactNode, type Ref } from "react"
import { createPortal } from "react-dom"
import dynamic from "next/dynamic"
import type { PlayerRef } from "@remotion/player"
import { Expand, ListPlus, Magnet, Minus, Pause, Play, Plus, Redo2, Scissors, SkipBack, SkipForward, Trash2, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"
import { separateAudio, originalAudio, updateClip, applyGeneratedAudio, addVisualTrack, deleteClips, findClip, insertClip, replaceClip, splitClips } from "@/lib/workflow/edit-commands"
import { clipEnd, editDuration, type EditClip, type EditDoc } from "@/lib/workflow/edit-schema"
import type { VideoDoc } from "@/lib/video-dsl/schema"
import type { EditCandidate, SubtitleProposal } from "@/lib/workflow/edit-candidate"
import { uid } from "@/lib/uid"
import { EditInspector } from "./edit-inspector"
import { EditTimeline, timecode } from "./edit-timeline"
import { EditAssets, mediaClip, type MediaKind } from "./edit-assets"

const Player = dynamic(() => import("./edit-player"), {
  ssr: false,
  loading: () => <p role="status" className="grid h-full place-items-center text-xs text-muted-foreground">正在加载预览…</p>,
})

export type TimelineEditorActions = {
  applySubtitle: (proposal: SubtitleProposal) => void
  openCandidates: (items: EditCandidate[]) => void
  commitDoc: (change: (doc: EditDoc) => EditDoc) => void
  insertMedia: (kind: MediaKind, url: string, name: string) => Promise<void>
}

// 编辑器将已完成的命令交给上层保存，候选稿仅更新当前显示。
export function TimelineEditor({ actions, initialDoc, settings, onChange, projectId, sourceDoc, onSelectClip, assetMount, inspectorExtra }: {
  actions: Ref<TimelineEditorActions>
  initialDoc: EditDoc
  settings: ReactNode
  onChange: (doc: EditDoc) => void
  projectId: string
  sourceDoc?: VideoDoc
  onSelectClip: (id: string | undefined) => void
  assetMount: HTMLElement | null
  inspectorExtra?: ReactNode
}) {
  const [doc, setDoc] = useState(initialDoc)
  const [draft, setDraft] = useState<EditDoc | null>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [activeTrack, setActiveTrack] = useState(initialDoc.tracks[0]?.id ?? "")
  const [showSettings, setShowSettings] = useState(false)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [snap, setSnap] = useState(true)
  const [scale, setScale] = useState(2)
  const [height, setHeight] = useState(350)
  const audition = useRef<HTMLAudioElement | null>(null)
  const [agentCandidates, setAgentCandidates] = useState<EditCandidate[]>([])
  const [candidate, setCandidate] = useState<{ id: string; clip: EditClip; generated?: EditCandidate } | null>(null)
  const candidateLoad = useRef(0)
  const inspector = useRef<HTMLDivElement>(null)
  const [previewing, setPreviewing] = useState(false)
  const [replacing, setReplacing] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const latestDoc = useRef(initialDoc)
  const [extracting, setExtracting] = useState(false)
  const [clipMenu, setClipMenu] = useState<{ id: string; x: number; y: number } | null>(null)

  // 提取期间允许继续编辑，回写时核对素材地址并使用最新入点。
  async function extractOriginal(id: string, videoUrl: string) {
    setExtracting(true)
    try {
      const response = await fetch(`/api/projects/${projectId}/extract-audio`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ videoUrl, purpose: "edit" }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      const current = latestDoc.current
      const video = findClip(current, id)?.clip
      if (video?.kind === "video" && video.asset.url === videoUrl) commit(separateAudio(current, id, result.url))
    } catch (error) {
      toast(error instanceof Error ? error.message : "提取音轨失败", "error")
    } finally {
      setExtracting(false)
    }
  }
  const toast = useToast()
  const resize = useRef<{ y: number; height: number } | null>(null)
  const player = useRef<PlayerRef>(null)
  const raf = useRef(0)
  const history = useRef<{ past: EditDoc[]; future: EditDoc[] }>({ past: [], future: [] })
  const duration = editDuration(doc)
  const shownFrame = Math.min(frame, duration - 1)
  const track = doc.tracks.find((row) => row.id === activeTrack) ?? doc.tracks[0]
  const selectedId = selected.size === 1 ? [...selected][0] : undefined
  const selectedItem = selectedId ? findClip(doc, selectedId)?.clip : undefined
  const origin = selectedItem?.originId
  const scene = sourceDoc?.scenes.find((scene) => scene.id === origin)
  const line = sourceDoc?.scenes.flatMap((scene) => scene.lines).find((line) => line.id === origin)
  const newSource = selectedItem && (selectedItem.kind === "image" || selectedItem.kind === "video") ? scene?.imageUrl
    : selectedItem?.kind === "audio" || selectedItem?.kind === "subtitle" ? line?.audioUrl : undefined

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  // 合并拖动中的寻帧；松手后使用最后坐标同步寻帧。
  function seek(at: number, final = true) {
    const next = Math.max(0, Math.min(duration - 1, at))
    player.current?.pause()
    setFrame(next)
    cancelAnimationFrame(raf.current)
    if (final) player.current?.seekTo(next)
    else raf.current = requestAnimationFrame(() => player.current?.seekTo(next))
  }

  // 播放事件由同一实例回传，折叠左栏时无需重新定位。
  const onFrame = useCallback((at: number) => setFrame(at), [])

  // 播放成片前暂停候选试听，避免两路音频叠在一起。
  const onPlay = useCallback((active: boolean) => {
    if (active) audition.current?.pause()
    setPlaying(active)
  }, [])

  // 每个命令一次入栈，撤销与重做结果也进入自动保存。
  function commit(next: EditDoc) {
    if (next === latestDoc.current) return
    history.current.past.push(latestDoc.current)
    history.current.future = []
    publish(next)
  }

  // 统一发布已完成的用户操作。
  function publish(next: EditDoc) {
    latestDoc.current = next
    setDoc(next)
    setDraft(null)
    onChange(next)
  }

  // 按操作粒度恢复历史版本。
  function undo(redo = false) {
    const from = redo ? history.current.future : history.current.past
    const to = redo ? history.current.past : history.current.future
    const next = from.pop()
    if (!next) return
    to.push(doc)
    publish(next)
  }

  // 新字幕沿播放头插入，后续可在属性区改字和精修。
  function addSubtitle() {
    const track = doc.tracks.find((track) => track.kind === "subtitle")
    if (!track) return
    const id = uid()
    commit(insertClip(doc, track.id, { id, kind: "subtitle", text: "新字幕", startFrame: shownFrame, durationInFrames: doc.fps }))
    select(new Set([id]))
    setActiveTrack(track.id)
  }

  // 多选切分共享同一个播放帧。
  function split() {
    commit(splitClips(doc, selected, shownFrame))
  }

  // 维护选区，并让对话知道用户选中的单个目标。
  function select(ids: Set<string>) {
    setSelected(ids)
    onSelectClip(ids.size === 1 ? [...ids][0] : undefined)
  }

  // 素材元数据读取结束后基于最新稿应用，保留期间的其他编辑。
  async function pick(kind: MediaKind, url: string, name: string, targetId?: string, sourceFrames?: number) {
    const request = targetId ? ++candidateLoad.current : undefined
    setReading(true)
    try {
      const incoming = await mediaClip(kind, url, name, shownFrame, sourceFrames)
      if (targetId) {
        if (request !== candidateLoad.current) return
        setCandidate({ id: targetId, clip: incoming })
        setPreviewing(false)
        setReplacing(null)
        setAgentCandidates([])
        return
      }
      const current = latestDoc.current
      const next = insertClip(current, track.id, incoming)
      if (next === current) throw new Error("请选择与素材类型相符的轨道")
      commit(next)
      select(new Set([incoming.id]))
      const inserted = findClip(next, incoming.id)?.clip
      if (inserted) {
        setFrame(inserted.startFrame)
        player.current?.pause()
        requestAnimationFrame(() => player.current?.seekTo(Math.min(inserted.startFrame, editDuration(next) - 1)))
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "读取素材失败", "error")
    } finally {
      setReading(false)
    }
  }

  // 读取候选片段的时长，只展示最近一次打开的结果。
  async function openGenerated(item: EditCandidate) {
    const request = ++candidateLoad.current
    setCandidate(null)
    setPreviewing(false)
    try {
      const clip = await mediaClip(item.kind, item.url, item.name, shownFrame, item.sourceFrames)
      if (request === candidateLoad.current) setCandidate({ id: item.clipId ?? clip.id, clip, generated: item })
    } catch (error) {
      if (request === candidateLoad.current) toast(error instanceof Error ? error.message : "无法读取候选素材", "error")
    }
  }

  // 从任务历史打开时切回片段属性，单条候选直接进入试听。
  function openCandidates(items: EditCandidate[]) {
    player.current?.pause()
    setShowSettings(false)
    setReplacing(null)
    setAgentCandidates(items)
    if (inspector.current) inspector.current.scrollTop = 0
    if (items.length === 1) {
      void openGenerated(items[0])
    } else {
      candidateLoad.current++
      setCandidate(null)
      setPreviewing(false)
    }
  }

  // 切换候选或离开剪辑器时停止独立试听。
  useEffect(() => () => {
    audition.current?.pause()
    audition.current = null
  }, [candidate, previewing])

  // 试听短音频候选，放入剪辑稿前仍需满足原片段时长。
  function listen(clip: EditClip) {
    if (clip.kind !== "audio") return
    player.current?.pause()
    const audio = audition.current ?? new Audio(clip.asset.url)
    if (!audio.paused) {
      audio.pause()
      return
    }
    audition.current = audio
    void audio.play().catch(() => toast("候选音频无法播放", "error"))
  }

  // 每份候选只计算一次预览稿，避免播放时逐帧重建合成入参。
  const candidateDoc = useMemo(() => {
    const next = candidate
    if (!next) return doc
    // 预览期间改换了原素材，候选不能覆盖新素材。
    if (next.generated?.sourceUrl) {
      const source = findClip(doc, next.id)?.clip
      if (!source || source.kind === "subtitle" || source.asset?.url !== next.generated.sourceUrl) return doc
    }
    // 字幕改字或改时长后不允许应用过期的配音。
    if (next.generated?.subtitleText !== undefined) {
      const line = findClip(doc, next.id)?.clip
      if (line?.kind !== "subtitle" || line.text !== next.generated.subtitleText) return doc
    }
    if (next.generated?.audioTrack && next.clip.kind === "audio") {
      return applyGeneratedAudio(doc, next.generated.audioTrack, next.clip, next.generated.clipId, next.generated.spokenText)
    }
    const target = findClip(doc, next.id)?.clip
    if (target?.kind !== "subtitle" || next.clip.kind !== "audio") return replaceClip(doc, next.id, next.clip)
    const voice = doc.tracks.find((row) => row.kind === "voice")
    if (!voice) return doc
    const linked = voice.clips.find((clip) => clip.originId && clip.originId === target.originId && clip.startFrame === target.startFrame)
    if (linked) return replaceClip(doc, linked.id, next.clip)
    const clip = { ...next.clip, startFrame: target.startFrame, originId: target.originId }
    if (voice.clips.some((existing) => clipEnd(existing) > clip.startFrame && existing.startFrame < clipEnd(clip))) return doc
    return insertClip(doc, voice.id, clip)
  }, [candidate, doc])

  // 文字提案沿用编辑器历史记录，一次撤销还原原字幕。
  function applySubtitle(proposal: SubtitleProposal) {
    const target = findClip(doc, proposal.clipId)?.clip
    if (target?.kind !== "subtitle" || target.text !== proposal.original) {
      toast("原字幕已变化，请重新提出修改", "error")
      return
    }
    commit(updateClip(doc, target.id, clip => clip.kind === "subtitle" ? { ...clip, text: proposal.text } : clip))
  }
  useImperativeHandle(actions, () => ({
    applySubtitle,
    openCandidates,
    commitDoc: (change: (current: EditDoc) => EditDoc) => commit(change(latestDoc.current)),
    insertMedia: (kind: MediaKind, url: string, name: string) => pick(kind, url, name),
  }))

  const readyCandidate = candidateDoc !== doc
  const mediaKinds: MediaKind[] = track?.kind === "visual" ? ["image", "video"]
    : track?.kind === "voice" || track?.kind === "music" ? ["audio"] : []
  const replaceKinds: MediaKind[] = selectedItem?.kind === "image" || selectedItem?.kind === "video"
    ? ["image", "video"] : selectedItem?.kind === "audio" ? ["audio"] : []
  const assets = track && mediaKinds.length > 0 && (
    <EditAssets key={track.kind} projectId={projectId} kinds={mediaKinds} label="从素材库添加"
      onError={(error) => toast(error, "error")} onPick={(kind, url, name) => void pick(kind, url, name)} />
  )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 overflow-auto">
        <main className="flex min-w-[240px] flex-1 flex-col bg-accent/70 px-4 py-2">
          <header className="flex shrink-0 items-center justify-between py-1 text-xs">
            <span className="font-medium text-ink">成片预览</span>
            <span className="text-muted-foreground">{doc.aspect} · {doc.fps} fps</span>
          </header>
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg">
            <Player doc={previewing ? candidateDoc : draft ?? doc} initialFrame={shownFrame}
              playerRef={player} onFrame={onFrame} onPlay={onPlay} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 py-1">
            <span className="font-mono text-[11px] tabular-nums text-ink">
              {timecode(shownFrame, doc.fps)} <span className="text-muted-foreground">/ {timecode(duration, doc.fps)}</span>
            </span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-xs" aria-label="上一帧" onClick={() => seek(shownFrame - 1)}><SkipBack /></Button>
              <Button size="icon-sm" className="rounded-full" aria-label={playing ? "暂停" : "播放"} onClick={(e) => player.current?.toggle(e)}>
                {playing ? <Pause /> : <Play />}
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="下一帧" onClick={() => seek(shownFrame + 1)}><SkipForward /></Button>
            </div>
            <Button variant="ghost" size="icon-xs" aria-label="全屏预览" onClick={() => player.current?.requestFullscreen()}><Expand /></Button>
          </div>
        </main>
        <aside className="flex w-[clamp(216px,22vw,300px)] shrink-0 flex-col border-l border-border bg-card">
          <div className="flex shrink-0 gap-2 border-b border-border px-2 py-1">
            <Button size="sm" variant={showSettings ? "ghost" : "secondary"} aria-pressed={!showSettings}
              onClick={() => setShowSettings(false)}>片段属性</Button>
            {settings && <Button size="sm" variant={showSettings ? "secondary" : "ghost"} aria-pressed={showSettings}
              onClick={() => setShowSettings(true)}>节目设定</Button>}
          </div>
          <div ref={inspector} className="min-h-0 flex-1 overflow-auto">
            {showSettings ? settings : <>
              {(agentCandidates.length > 0 || candidate) && <div className="space-y-2 px-3 py-2 text-xs">
                {agentCandidates.length > 1 && agentCandidates.every((item) => item.subtitleText) &&
                  <Button size="xs" onClick={() => {
                    // 整批成功才发布，撤销一次即可还原整条人声轨。
                    let updated = doc
                    for (const item of agentCandidates) {
                      const line = item.clipId && findClip(updated, item.clipId)?.clip
                      if (!line || line.kind !== "subtitle" || line.text !== item.subtitleText || !item.sourceFrames) {
                        return toast("字幕已变化，请重新配音", "error")
                      }
                      const next = applyGeneratedAudio(updated, "voice", {
                        id: uid(), kind: "audio", asset: { url: item.url, name: line.text },
                        startFrame: line.startFrame, durationInFrames: item.sourceFrames, sourceFrames: item.sourceFrames,
                        sourceInFrame: 0, volume: 1, muted: false,
                      }, line.id)
                      if (next === updated) return toast("人声轨冲突：" + line.text, "error")
                      updated = next
                    }
                    commit(updated)
                    setCandidate(null)
                    setPreviewing(false)
                    setAgentCandidates([])
                  }}>按人声重排并应用 {agentCandidates.length} 句</Button>}
                {agentCandidates.map((item) => <Button key={item.url} variant="outline" size="xs"
                  onClick={() => void openGenerated(item)}>
                  打开 {item.subtitleText?.slice(0, 12) ?? item.name}
                </Button>)}
                {candidate && (
                  <div className="space-y-2 rounded-lg border border-border bg-accent/50 p-2">
                    {candidate.generated?.spokenText && <p>按自然语速同步字幕，后续台词和对应插画随时长调整。</p>}
                    <p className="font-medium">{candidate.clip.kind !== "subtitle" && candidate.clip.asset?.name}</p>
                    {!readyCandidate && <p className="text-muted-foreground">{candidate.generated ? "请检查目标片段和同轨空位。新增人声从播放头开始，配乐从片头开始。" : "当前片段无法容纳此素材，请先调整取用范围或时长。"}</p>}
                    <div className="flex flex-wrap gap-1">
                      {candidate.clip.kind === "audio" && <Button size="xs" variant="outline" onClick={() => listen(candidate.clip)}>试听 / 暂停</Button>}
                      <Button size="xs" variant="outline" disabled={!readyCandidate} onClick={() => {
                        if (previewing) setPreviewing(false)
                        else {
                          const at = findClip(candidateDoc, candidate.id)?.clip.startFrame
                          if (at !== undefined) seek(at)
                          setPreviewing(true)
                        }
                      }}>{previewing ? "退出预览" : "预览效果"}</Button>
                      <Button size="xs" disabled={!readyCandidate} onClick={() => {
                        commit(candidateDoc)
                        if (candidate.generated && !(candidate.generated.subtitleText && agentCandidates.length > 1)) setAgentCandidates([])
                        setPreviewing(false)
                        setCandidate(null)
                      }}>{candidate.generated && !candidate.generated.clipId ? "确认入轨" : "确认替换"}</Button>
                      <Button size="xs" variant="ghost" onClick={() => { setPreviewing(false); setCandidate(null) }}>取消</Button>
                    </div>
                  </div>
                )}
              </div>}
              {inspectorExtra}
              <EditInspector key={[...selected].join(",")} doc={doc} ids={selected} onCommit={commit} onSplit={split} extracting={extracting} onExtract={sourceDoc ? undefined : extractOriginal} />
              <div className="space-y-2 px-3 pb-3 text-xs">
                {selectedId && replaceKinds.length > 0 && (
                  replacing === selectedId ? (
                    <EditAssets projectId={projectId} kinds={replaceKinds} label="选择替换素材"
                      onError={(error) => toast(error, "error")}
                      onPick={(kind, url, name) => void pick(kind, url, name, selectedId)} />
                  ) : <Button variant="outline" size="xs" onClick={() => setReplacing(selectedId)}>替换素材</Button>
                )}
                {selectedId && selectedItem && newSource &&
                  (!("asset" in selectedItem) || newSource !== selectedItem.asset?.url) && (
                  <Button variant="outline" size="xs" disabled={reading}
                    onClick={() => void pick(selectedItem.kind === "audio" || selectedItem.kind === "subtitle" ? "audio" : "image", newSource, "新版初稿素材", selectedId)}>
                    查看新版初稿素材
                  </Button>
                )}
              </div>
            </>}
          </div>
        </aside>
      </div>
      <section aria-label="多轨时间轴" className="relative flex max-h-[64%] min-h-32 shrink-0 flex-col border-t border-border bg-card" style={{ height }}>
        <Button variant="ghost" size="xs" aria-label="调整时间轴高度" className="absolute -top-2 left-1/2 z-30 h-4 w-16 -translate-x-1/2 cursor-ns-resize touch-none"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            resize.current = { y: event.clientY, height: event.currentTarget.closest("section")!.clientHeight }
          }}
          onPointerMove={(event) => {
            if (resize.current) setHeight(Math.max(128, Math.min(window.innerHeight * 0.62, resize.current.height + resize.current.y - event.clientY)))
          }}
          onPointerUp={() => { resize.current = null }}
          onPointerCancel={() => { resize.current = null }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
            event.preventDefault()
            setHeight((current) => Math.max(128, Math.min(window.innerHeight * 0.62, current + (event.key === "ArrowUp" ? 24 : -24))))
          }}>
          <span className="h-1 w-8 rounded-full bg-muted-foreground/50" />
        </Button>
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1.5">
          <span className="px-1 text-xs font-medium">时间轴</span>
          <Button variant="ghost" size="icon-xs" aria-label="撤销" disabled={!history.current.past.length} onClick={() => undo()}><Undo2 /></Button>
          <Button variant="ghost" size="icon-xs" aria-label="重做" disabled={!history.current.future.length} onClick={() => undo(true)}><Redo2 /></Button>
          <Button variant="secondary" size="xs" disabled={!selected.size} onClick={split}><Scissors />分割</Button>
          <Button variant="ghost" size="icon-xs" aria-label="删除" disabled={!selected.size} onClick={() => commit(deleteClips(doc, selected))}><Trash2 /></Button>
          <Button variant="ghost" size="xs" disabled={selected.size !== 1} onClick={() => commit(deleteClips(doc, selected, true))}>删除并合缝</Button>
          <div className="flex-1" />
          <Button variant={snap ? "secondary" : "ghost"} size="xs" aria-pressed={snap} onClick={() => setSnap(!snap)}><Magnet />吸附</Button>
          <Button variant="ghost" size="icon-xs" aria-label="缩小时间轴" onClick={() => setScale(Math.max(0.35, scale / 1.5))}><Minus /></Button>
          <Button variant="ghost" size="icon-xs" aria-label="放大时间轴" onClick={() => setScale(Math.min(32, scale * 1.5))}><Plus /></Button>
          <Button variant="outline" size="xs" onClick={addSubtitle}>新增字幕</Button>
          <Button variant="outline" size="xs" onClick={() => commit(addVisualTrack(doc))}><ListPlus />新增画面轨</Button>
          {!assetMount && assets}
        </div>
        <EditTimeline doc={doc} shown={draft ?? doc} frame={shownFrame} scale={scale} snap={snap} selected={selected}
          activeTrack={activeTrack} onTrack={setActiveTrack} onSelect={select} onSeek={seek} onDraft={setDraft} onCommit={commit}
          onClipContextMenu={(id, x, y) => setClipMenu({ id, x, y })} />
      </section>
      {clipMenu && (() => {
        const target = findClip(doc, clipMenu.id)?.clip
        if (!target) return null
        const pair = originalAudio(doc, target.id)
        return (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setClipMenu(null)} onContextMenu={e => { e.preventDefault(); setClipMenu(null) }} />
            <div
              className="fixed z-50 w-44 rounded-xl border border-border bg-card p-1 text-xs text-ink shadow-xl"
              style={{ left: clipMenu.x, top: clipMenu.y }}
            >
              {!sourceDoc && target.kind === "video" && !pair && (
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => { setClipMenu(null); void extractOriginal(target.id, target.asset.url) }}
                  className="flex w-full rounded-lg px-3 py-1.5 text-left hover:bg-accent disabled:opacity-50"
                >
                  {extracting ? "提取音轨中…" : "分离音频"}
                </button>
              )}
              {pair && (
                <button
                  type="button"
                  onClick={() => {
                    setClipMenu(null)
                    commit(updateClip(doc, pair.id, c => c.kind === "audio" ? { ...c, videoId: undefined } : c))
                  }}
                  className="flex w-full rounded-lg px-3 py-1.5 text-left hover:bg-accent"
                >
                  解除原声关联
                </button>
              )}
              <button
                type="button"
                onClick={() => { setClipMenu(null); split() }}
                className="flex w-full rounded-lg px-3 py-1.5 text-left hover:bg-accent"
              >
                在播放头分割
              </button>
              <button
                type="button"
                onClick={() => { setClipMenu(null); commit(deleteClips(doc, new Set([target.id]), true)) }}
                className="flex w-full rounded-lg px-3 py-1.5 text-left text-destructive hover:bg-accent"
              >
                删除并合缝
              </button>
            </div>
          </>
        )
      })()}
      {assetMount && createPortal(assets || <p className="text-xs text-muted-foreground">选择画面、人声或背景音乐轨后添加素材</p>, assetMount)}
    </div>
  )
}
