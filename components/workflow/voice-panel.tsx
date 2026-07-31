"use client"

// 音色选择 + 「重新配音」。
//
// 单独一条路径而不是复用「一键生成」:换个嗓子不该把剧本、定妆图、插画全部重做 ——
// 那些花了真钱,而且用户可能已经手改过。这里只替换 lines 的音频和时长。
import { useCallback, useRef, useState } from "react"
import { Loader2, Volume2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { NARRATOR_VOICES, DEFAULT_VOICE_ID } from "@/lib/workflow/voices"
import type { ShowSettings, VideoDoc } from "@/lib/video-dsl/schema"

type VoiceEvent =
  | { type: "stage"; message: string }
  | { type: "lineAudio"; sceneId: string; lineId: string; audioUrl: string; durationSec: number }
  | { type: "saved"; version: string }
  | { type: "warn"; message: string }
  | { type: "doneVoiceover"; ok: number; total: number }
  | { type: "error"; message: string }

export function VoicePanel({
  projectId,
  episodeId,
  doc,
  show,
  onVoiceChange,
  onLineAudio,
  onSaved,
  onRunningChange,
}: {
  projectId: string
  episodeId: string
  doc: VideoDoc
  /// 音色是**节目级**设定:换了整档节目都用它
  show: ShowSettings
  onVoiceChange: (voice: string) => void
  onLineAudio: (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => void
  onSaved: (version: string) => void
  onRunningChange: (running: boolean) => void
}) {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const current = show.voice || DEFAULT_VOICE_ID
  const lineCount = doc.scenes.reduce((n, s) => n + s.lines.filter((l) => l.text.trim()).length, 0)

  const run = useCallback(async () => {
    if (running || lineCount === 0) return
    setRunning(true)
    onRunningChange(true)
    setProgress({ done: 0, total: lineCount })
    setNote(null)
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch(`/api/projects/${projectId}/episodes/${episodeId}/voiceover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: current }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        setNote(err.error ?? `请求失败(HTTP ${res.status})`)
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let done = 0

      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? "" // 半行留着,下一块拼上
        for (const raw of lines) {
          if (!raw.trim()) continue
          let e: VoiceEvent
          try {
            e = JSON.parse(raw) as VoiceEvent
          } catch {
            continue
          }
          if (e.type === "lineAudio") {
            done++
            setProgress({ done, total: lineCount })
            onLineAudio(e.sceneId, e.lineId, e.audioUrl, e.durationSec)
          } else if (e.type === "saved") {
            onSaved(e.version)
          } else if (e.type === "warn" || e.type === "error") {
            setNote(e.message)
          } else if (e.type === "doneVoiceover") {
            setNote(e.ok === e.total ? `全部完成(${e.ok} 句)` : `完成 ${e.ok}/${e.total} 句`)
          }
        }
      }
    } catch (error) {
      setNote(
        controller.signal.aborted
          ? "已停止(服务端会把当前这批跑完)"
          : error instanceof Error
            ? error.message
            : "重新配音失败",
      )
    } finally {
      setRunning(false)
      onRunningChange(false)
      abortRef.current = null
      setProgress(null)
    }
  }, [running, lineCount, projectId, episodeId, current, onLineAudio, onSaved, onRunningChange])

  return (
    <div className="border-b border-border px-4 py-3">
      <div className="mb-2 flex items-center gap-1.5">
        <Volume2 className="h-3.5 w-3.5 text-vermilion" />
        <span className="text-xs font-semibold tracking-tight text-ink">旁白音色</span>
        <span className="ml-auto text-[10px] text-muted-foreground">{lineCount} 句</span>
      </div>

      <div className="space-y-1">
        {NARRATOR_VOICES.map((v) => (
          <button
            key={v.id}
            onClick={() => onVoiceChange(v.id)}
            disabled={running}
            className={cn(
              "block w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:opacity-50",
              v.id === current
                ? "border-vermilion bg-vermilion/[0.06]"
                : "border-border hover:border-foreground/20",
            )}
          >
            <div
              className={cn(
                "text-[11px] font-medium",
                v.id === current ? "text-vermilion" : "text-ink",
              )}
            >
              {v.label}
            </div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{v.hint}</div>
          </button>
        ))}
      </div>

      <div className="mt-2 flex gap-1.5">
        <button
          onClick={() => void run()}
          disabled={running || lineCount === 0}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:border-foreground/20 disabled:opacity-40"
        >
          {running ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              {progress ? `重配中 ${progress.done}/${progress.total}` : "重配中…"}
            </>
          ) : (
            "用这个音色重新配音"
          )}
        </button>
        {running && (
          <button
            onClick={() => abortRef.current?.abort()}
            className="rounded-md border border-border px-2 text-[11px] text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
          >
            停止
          </button>
        )}
      </div>

      <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
        只重配音频,剧本、定妆图、插画都保留不动。音色是整档节目共用的。
      </p>
      {note && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{note}</p>}
    </div>
  )
}
