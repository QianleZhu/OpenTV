"use client"

// 「一键生成」面板:给个主题 → 跑 LangGraph 管线 → 段落和配图逐步回填到右边。
//
// 这里消费的是 NDJSON 流。刻意做成**逐步应用**而不是等全部跑完:
// 文案一到就写进文档(此刻已经能预览纯文字视频),配图一张到就补一张 ——
// 用户看着视频长出来,而不是盯着转圈等几分钟。
import { useCallback, useRef, useState } from "react"
import { Loader2, Sparkles, Square } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Scene, VideoDoc } from "@/lib/video-dsl/schema"

/// 与 lib/workflow/graph.ts 的 PipelineEvent 对应(那边是服务端类型,这边独立声明,
/// 避免把 server-only 模块拖进客户端 bundle)。
type PipelineEvent =
  | { type: "stage"; stage: string; message: string }
  | { type: "scenes"; scenes: Scene[]; message: string }
  | { type: "image"; sceneId: string; url: string }
  | { type: "warn"; message: string }
  | { type: "done"; scenes: Scene[] }
  | { type: "error"; message: string }

export function GeneratePanel({
  projectId,
  doc,
  onScenes,
  onSceneImage,
}: {
  projectId: string
  doc: VideoDoc
  onScenes: (scenes: Scene[]) => void
  onSceneImage: (sceneId: string, url: string) => void
}) {
  const [topic, setTopic] = useState("")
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
    setLog([])
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch(`/api/projects/${projectId}/workflow/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: t, doc }),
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
            case "image":
              onSceneImage(event.sceneId, event.url)
              break
            case "warn":
              append("warn", event.message)
              break
            case "error":
              append("error", event.message)
              break
            case "done":
              onScenes(event.scenes)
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
      abortRef.current = null
    }
  }

  return (
    <div className="border-b border-border p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-vermilion" />
        <span className="text-xs font-semibold tracking-tight text-ink">一键生成</span>
        <span className="ml-auto text-[10px] text-muted-foreground">文案 → 自评 → 配图</span>
      </div>

      <textarea
        rows={2}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        disabled={running}
        placeholder="这支视频要讲什么?例:AI 会不会取代程序员"
        className="w-full resize-none rounded-lg border border-border bg-paper px-2.5 py-2 text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion disabled:opacity-60 placeholder:text-muted-foreground/60"
      />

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
