"use client"

// 左侧 Agent 对话。它**提议**段落,由用户点「应用」写进文档 ——
// 不直接改,因为用户此刻可能有未保存的手改,而且这样「Agent 改」和「人手改」
// 走的是同一条保存路径,乐观锁与撤销才有统一语义。
import { useEffect, useRef, useState } from "react"
import type { UIMessage } from "ai"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { ArrowUp, Check, Loader2, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  sceneSchema,
  type Character,
  type Scene,
  type ShowSettings,
  type VideoDoc,
} from "@/lib/video-dsl/schema"
import { GeneratePanel } from "./generate-panel"
import { VoicePanel } from "./voice-panel"

/// 从消息 parts 里挖出 propose_scenes 的入参。AI SDK 把工具调用铺成
/// `tool-<name>` 类型的 part,入参在 .input 上。
function extractProposal(part: unknown): Scene[] | null {
  if (!part || typeof part !== "object") return null
  const p = part as { type?: string; input?: { scenes?: unknown } }
  if (p.type !== "tool-propose_scenes" || !p.input?.scenes) return null
  const parsed = sceneSchema.array().safeParse(p.input.scenes)
  return parsed.success ? parsed.data : null
}

export function WorkflowAgentPanel({
  projectId,
  episodeId,
  doc,
  show,
  initialMessages,
  onApplyScenes,
  onSceneImage,
  onCharacters,
  onCharacterSheet,
  onLineAudio,
  onShowChange,
  onSaved,
  onRunningChange,
}: {
  projectId: string
  episodeId: string
  doc: VideoDoc
  show: ShowSettings
  /// 服务端读出来的历史消息 —— 「切会话 = 切集」,所以每集自带自己的对话
  initialMessages: UIMessage[]
  onApplyScenes: (scenes: Scene[]) => void
  onSceneImage: (sceneId: string, url: string) => void
  onCharacters: (characters: Character[]) => void
  onCharacterSheet: (characterId: string, url: string) => void
  onLineAudio: (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => void
  onShowChange: (patch: Partial<ShowSettings>) => void
  onSaved: (version: string) => void
  onRunningChange: (running: boolean) => void
}) {
  const [input, setInput] = useState("")
  const [applied, setApplied] = useState<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)

  const { messages, sendMessage, status, error } = useChat({
    // 每集一份对话:id 绑定 episodeId,切集时 useChat 会换一份状态而不是接着上一集聊
    id: episodeId,
    messages: initialMessages,
    transport: new DefaultChatTransport({
      api: `/api/projects/${projectId}/episodes/${episodeId}/chat`,
    }),
  })

  const busy = status === "submitted" || status === "streaming"

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" })
  }, [messages])

  function submit() {
    const text = input.trim()
    if (!text || busy) return
    setInput("")
    // 不用把文档传上去了:服务端按 episodeId 自己从库里读这一集的现状和节目设定,
    // 比前端传更可靠(前端那份可能有未保存的改动,反而会让 Agent 看到不一致的状态)。
    void sendMessage({ text })
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Sparkles className="h-3.5 w-3.5 text-vermilion" />
        <span className="text-sm font-semibold tracking-tight text-ink">Agent</span>
        <span className="ml-auto text-[11px] text-muted-foreground">说想做什么内容</span>
      </div>

      {/* 一键跑整条管线(文案→自评→修订→配图)。下面的对话用来做局部微调 ——
          两条路都汇到同一份文档,不是两套数据。 */}
      <GeneratePanel
        projectId={projectId}
        episodeId={episodeId}
        onScenes={onApplyScenes}
        onSceneImage={onSceneImage}
        onCharacters={onCharacters}
        onCharacterSheet={onCharacterSheet}
        onLineAudio={onLineAudio}
        onSaved={onSaved}
        onRunningChange={onRunningChange}
      />

      {/* 换音色只重配音频,不重跑管线 —— 剧本/定妆图/插画都是花过钱的,不该被顺带重做 */}
      <VoicePanel
        projectId={projectId}
        episodeId={episodeId}
        doc={doc}
        show={show}
        onVoiceChange={(voice) => onShowChange({ voice })}
        onLineAudio={onLineAudio}
        onSaved={onSaved}
        onRunningChange={onRunningChange}
      />

      <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              这一集的剧本可以让我改 —— 说哪里不对就行。整档节目的画幅/风格/音色在右边设定里改。
            </p>
            <div className="space-y-1.5">
              {[
                "把第 3 幕拆成两幕,场景跳得太快了",
                "开场钩子再狠一点,现在太平了",
                "第 5 幕的旁白太书面,改口语一些",
              ].map((s) => (
                <button
                  key={s}
                  onClick={() => setInput(s)}
                  className="block w-full rounded-lg border border-border px-2.5 py-2 text-left text-[11px] leading-relaxed text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={cn("space-y-2", m.role === "user" && "flex justify-end")}>
            {m.role === "user" ? (
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3 py-2 text-xs leading-relaxed text-paper">
                {m.parts
                  .filter((p): p is { type: "text"; text: string } => p.type === "text")
                  .map((p) => p.text)
                  .join("")}
              </div>
            ) : (
              m.parts.map((part, i) => {
                const scenes = extractProposal(part)
                if (scenes) {
                  const key = `${m.id}-${i}`
                  const done = applied.has(key)
                  return (
                    <div key={key} className="rounded-xl border border-border bg-paper p-3">
                      <div className="mb-2 text-[11px] font-medium text-ink">
                        Agent 提议了 {scenes.length} 幕 ·{" "}
                        {scenes.reduce((n, s) => n + s.lines.length, 0)} 句
                      </div>
                      <ol className="mb-2.5 space-y-1">
                        {scenes.map((s, si) => (
                          <li key={s.id} className="text-[11px] leading-relaxed text-muted-foreground">
                            <span className="font-mono text-[10px]">
                              {String(si + 1).padStart(2, "0")}
                            </span>{" "}
                            <span className="text-ink">
                              {s.kind === "hook" ? s.headline || "开场" : s.lines[0]?.text || "(空)"}
                            </span>
                            {s.lines.length > 1 && <span className="ml-1">…+{s.lines.length - 1} 句</span>}
                          </li>
                        ))}
                      </ol>
                      <button
                        disabled={done}
                        onClick={() => {
                          onApplyScenes(scenes)
                          setApplied((prev) => new Set(prev).add(key))
                        }}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-opacity",
                          done
                            ? "bg-accent text-muted-foreground"
                            : "bg-ink text-paper hover:opacity-90",
                        )}
                      >
                        {done ? (
                          <>
                            <Check className="h-3 w-3" /> 已应用
                          </>
                        ) : (
                          "应用到右边"
                        )}
                      </button>
                    </div>
                  )
                }
                if (part.type === "text") {
                  return (
                    <p
                      key={`${m.id}-${i}`}
                      className="whitespace-pre-wrap text-xs leading-relaxed text-ink"
                    >
                      {part.text}
                    </p>
                  )
                }
                return null
              })
            )}
          </div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            正在思考…
          </div>
        )}
        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-[11px] leading-relaxed text-destructive">
            {error.message || "对话出错"}。若提示未配置密钥,去「设置 → AI 服务」填 Evolink Key。
          </p>
        )}
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2 rounded-xl border border-border bg-paper p-2 focus-within:border-vermilion">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            placeholder="想做什么内容?Enter 发送,Shift+Enter 换行"
            className="max-h-32 min-h-6 flex-1 resize-none bg-transparent text-xs leading-relaxed text-ink outline-none placeholder:text-muted-foreground/60"
          />
          <button
            onClick={submit}
            disabled={!input.trim() || busy}
            aria-label="发送"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ink text-paper transition-opacity disabled:opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
