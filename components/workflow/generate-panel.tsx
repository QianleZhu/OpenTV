"use client"

// 「一键生成」面板:给个主题 → 跑 LangGraph 管线 → 段落和配图逐步回填到右边。
//
// 这里消费的是 NDJSON 流。刻意做成**逐步应用**而不是等全部跑完:
// 文案一到就写进文档(此刻已经能预览纯文字视频),配图一张到就补一张 ——
// 用户看着视频长出来,而不是盯着转圈等几分钟。
import { useCallback, useRef, useState } from "react"
import { Loader2, Sparkles, Square } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Character, Scene } from "@/lib/video-dsl/schema"

/// 与 lib/workflow/graph.ts 的 PipelineEvent 对应(那边是服务端类型,这边独立声明,
/// 避免把 server-only 模块拖进客户端 bundle)。
type PipelineEvent =
  | { type: "stage"; stage: string; message: string }
  | { type: "scenes"; scenes: Scene[]; message: string }
  | { type: "characters"; characters: Character[]; message: string }
  | { type: "characterSheet"; characterId: string; url: string }
  | { type: "image"; sceneId: string; url: string }
  | { type: "lineAudio"; sceneId: string; lineId: string; audioUrl: string; durationSec: number }
  | { type: "warn"; message: string }
  | { type: "done"; scenes: Scene[]; characters: Character[] }
  | { type: "saved"; version: string }
  | { type: "error"; message: string }

/// 目标时长档位。先做 1 分钟验证形态 —— 一集 7 分钟意味着几十张图,
/// 那个量级会真正需要队列 + 断点恢复,不该在验证阶段就撞上去。
const LENGTH_CHOICES = [
  { seconds: 60, label: "1 分钟", hint: "约 5-6 幕 / 20 句" },
  { seconds: 180, label: "3 分钟", hint: "约 15 幕 / 60 句" },
  { seconds: 420, label: "7 分钟", hint: "整集,图会很多、很慢" },
]

export function GeneratePanel({
  projectId,
  episodeId,
  onScenes,
  onSceneImage,
  onCharacters,
  onCharacterSheet,
  onLineAudio,
  onSaved,
  onRunningChange,
}: {
  projectId: string
  episodeId: string
  onScenes: (scenes: Scene[]) => void
  onSceneImage: (sceneId: string, url: string) => void
  onCharacters: (characters: Character[]) => void
  onCharacterSheet: (characterId: string, url: string) => void
  /// 管线每存一次库就回传新版本号 —— 客户端据此刷新乐观锁的 baseVersion
  onLineAudio: (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => void
  onSaved: (version: string) => void
  /// 生成期间服务端是唯一写者,让工作台把自动保存让出去(否则两边抢同一行,必 409)
  onRunningChange: (running: boolean) => void
}) {
  const [topic, setTopic] = useState("")
  const [targetSeconds, setTargetSeconds] = useState(60)
  const [running, setRunning] = useState(false)
  const [log, setLog] = useState<{ kind: "stage" | "warn" | "error"; text: string }[]>([])
  const abortRef = useRef<AbortController | null>(null)

  const append = useCallback((kind: "stage" | "warn" | "error", text: string) => {
    setLog((prev) => [...prev.slice(-30), { kind, text }])
  }, [])

  async function run() {
    const t = topic.trim()
    if (!t || running) return
    setRunning(true)
    onRunningChange(true)
    setLog([])
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch(`/api/projects/${projectId}/episodes/${episodeId}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 画幅/风格/音色/角色库都在节目设定里,服务端自己取 —— 不用前端传
        body: JSON.stringify({ topic: t, targetSeconds }),
        signal: controller.signal,
      })

      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        append("error", err.error ?? `请求失败(HTTP ${res.status})`)
        return
      }

      // NDJSON:按行切。注意跨 chunk 的半行要留在缓冲里,否则会 JSON.parse 失败 ——
      // 这是流式解析最常见的一个 bug。
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? "" // 最后一段可能是不完整的行,留着
        for (const line of lines) {
          if (!line.trim()) continue
          let event: PipelineEvent
          try {
            event = JSON.parse(line) as PipelineEvent
          } catch {
            continue // 坏行跳过,别让一行脏数据打断整条流
          }
          switch (event.type) {
            case "stage":
              append("stage", event.message)
              break
            case "scenes":
              onScenes(event.scenes)
              append("stage", event.message)
              break
            case "characters":
              onCharacters(event.characters)
              append("stage", event.message)
              break
            case "characterSheet":
              onCharacterSheet(event.characterId, event.url)
              break
            case "saved":
              onSaved(event.version)
              break
            case "image":
              onSceneImage(event.sceneId, event.url)
              break
            case "lineAudio":
              onLineAudio(event.sceneId, event.lineId, event.audioUrl, event.durationSec)
              break
            case "warn":
              append("warn", event.message)
              break
            case "error":
              append("error", event.message)
              break
            case "done":
              onScenes(event.scenes)
              onCharacters(event.characters)
              append("stage", "全部完成")
              break
          }
        }
      }
    } catch (error) {
      if (controller.signal.aborted) {
        append("warn", "已停止(服务端仍会把当前这一步跑完并存库)")
      } else {
        append("error", error instanceof Error ? error.message : "生成失败")
      }
    } finally {
      setRunning(false)
      onRunningChange(false)
      abortRef.current = null
    }
  }

  return (
    <div className="border-b border-border p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-vermilion" />
        <span className="text-xs font-semibold tracking-tight text-ink">一键生成</span>
        <span className="ml-auto text-[10px] text-muted-foreground">剧本 → 自评 → 定妆 → 出图 → 配音</span>
      </div>

      <textarea
        rows={2}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        disabled={running}
        placeholder="这一集讲谁的人生?例:初中生第一次被孤立"
        className="w-full resize-none rounded-lg border border-border bg-paper px-2.5 py-2 text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion disabled:opacity-60 placeholder:text-muted-foreground/60"
      />

      <div className="mt-2 flex gap-1">
        {LENGTH_CHOICES.map((c) => (
          <button
            key={c.seconds}
            onClick={() => setTargetSeconds(c.seconds)}
            disabled={running}
            title={c.hint}
            className={cn(
              "flex-1 rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors disabled:opacity-50",
              c.seconds === targetSeconds
                ? "border-vermilion bg-vermilion/10 text-vermilion"
                : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="mt-2 flex gap-1.5">
        <button
          onClick={() => void run()}
          disabled={!topic.trim() || running}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[11px] font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
        >
          {running ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              生成中…
            </>
          ) : (
            "开始生成"
          )}
        </button>
        {running && (
          <button
            onClick={() => abortRef.current?.abort()}
            aria-label="停止"
            className="inline-flex items-center justify-center rounded-md border border-border px-2.5 text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
          >
            <Square className="h-3 w-3" />
          </button>
        )}
      </div>

      {log.length > 0 && (
        <ul className="mt-2.5 max-h-32 space-y-0.5 overflow-y-auto">
          {log.map((l, i) => (
            <li
              key={i}
              className={cn(
                "text-[10px] leading-relaxed",
                l.kind === "error"
                  ? "text-destructive"
                  : l.kind === "warn"
                    ? "text-amber-600 dark:text-amber-500"
                    : "text-muted-foreground",
              )}
            >
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
