"use client"

import { Button } from "@/components/ui/button"
import type { CandidateRequest, SubtitleProposal } from "@/lib/workflow/edit-candidate"
// 对话只展示工具返回值，后台任务由服务端调度。
import { useEffect, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import type { UIMessage } from "ai"
import { ArrowUp, Check, Loader2 } from "lucide-react"
import { BrandMark } from "@/components/brand-mark"
import { cn } from "@/lib/utils"
import { sceneSchema, type Scene } from "@/lib/video-dsl/schema"

/* ── 消息 parts 解析 ── */

function extractProposal(part: unknown): Scene[] | null {
  if (!part || typeof part !== "object") return null
  const p = part as { type?: string; input?: { scenes?: unknown } }
  if (p.type !== "tool-propose_scenes" || !p.input?.scenes) return null
  const parsed = sceneSchema.array().safeParse(p.input.scenes)
  return parsed.success ? parsed.data : null
}

interface StartInput {
  topic: string
  extra?: string
  targetSeconds?: number
  mode?: "step" | "auto"
}

interface ContinueInput {
  phase: "characters" | "render" | "voice"
  feedback?: string
}

function extractContinue(part: unknown): { callId: string; input: ContinueInput } | null {
  if (!part || typeof part !== "object") return null
  const p = part as {
    type?: string
    toolCallId?: string
    state?: string
    input?: { phase?: unknown; feedback?: unknown }
  }
  if (p.type !== "tool-continue_production") return null
  if (p.input?.phase !== "characters" && p.input?.phase !== "render" && p.input?.phase !== "voice") return null
  if (p.state && p.state !== "output-available" && p.state !== "input-available") return null
  return {
    callId: p.toolCallId ?? "",
    input: {
      phase: p.input.phase,
      feedback: typeof p.input.feedback === "string" ? p.input.feedback : undefined,
    },
  }
}

function extractStart(part: unknown): { callId: string; input: StartInput } | null {
  if (!part || typeof part !== "object") return null
  const p = part as {
    type?: string
    toolCallId?: string
    state?: string
    input?: { topic?: unknown; extra?: unknown; targetSeconds?: unknown }
  }
  if (p.type !== "tool-start_production" || typeof p.input?.topic !== "string") return null
  const mode = (p.input as { mode?: unknown }).mode
  // 只认输入已经齐了的调用(流式期间 input 会分片到达)
  if (p.state && p.state !== "output-available" && p.state !== "input-available") return null
  return {
    callId: p.toolCallId ?? "",
    input: {
      topic: p.input.topic,
      extra: typeof p.input.extra === "string" ? p.input.extra : undefined,
      targetSeconds:
        typeof p.input.targetSeconds === "number" ? p.input.targetSeconds : undefined,
      mode: mode === "auto" ? "auto" : "step",
    },
  }
}

// 在制作对话中显示初稿建议及选中片段的定向替换建议。
export function WorkflowAgentPanel({
  projectId,
  episodeId,
  initialMessages,
  onApplyProposal,
  onCandidate,
  onSubtitle,
  taskLabels,
  selectedClipId,
  beforeTargetedChat,
}: {
  projectId: string
  episodeId: string
  /// 服务端读出来的历史 —— 「切会话 = 切集」,每集自带自己的对话
  initialMessages: UIMessage[]
  onApplyProposal: (scenes: Scene[]) => void
  onSubtitle?: (proposal: SubtitleProposal) => void
  taskLabels: Record<string, string>
  onCandidate?: (candidate: CandidateRequest) => Promise<boolean>
  selectedClipId?: string
  beforeTargetedChat?: () => Promise<boolean>
}) {
  const [input, setInput] = useState("")
  const [applied, setApplied] = useState<Set<string>>(new Set())
  const [generatingCandidate, setGeneratingCandidate] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const { messages, sendMessage, status, error } = useChat({
    // 每集一份对话:id 绑 episodeId,切集就换一份状态,不会接着上一集聊
    id: episodeId,
    messages: initialMessages,
    transport: new DefaultChatTransport({
      api: `/api/projects/${projectId}/episodes/${episodeId}/chat`,
    }),
  })
  const chatBusy = status === "submitted" || status === "streaming"

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" })
  }, [messages])

  // 选中片段先落库，服务端才能给 Agent 确定的替换目标。
  async function submit() {
    const text = input.trim()
    if (!text || chatBusy) return
    if (beforeTargetedChat && !await beforeTargetedChat()) return
    setInput("")
    // 不带文档:服务端按 episodeId 自己从库里读现状,比前端传更可靠
    void sendMessage({ text }, { body: { selectedClipId, timeline: !!onCandidate } })
  }


  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
        {/* 真品牌标,不是 lucide 的装饰图标 */}
        <BrandMark className="h-3.5 w-3.5 text-ink" />
        <span className="text-sm font-semibold tracking-tight text-ink">Agent</span>
        <span className="ml-auto text-[11px] text-muted-foreground">聊成熟了它才开工</span>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              这一集想讲什么?先跟我聊 —— 聊到你说「开始做」,我才会真的开工
              (写剧本 → 定妆 → 插画,会花生成额度)。
            </p>
            <div className="space-y-1.5">
              {[
                "这一集想讲:初中生第一次被孤立",
                "做一个反转结局的,主角最后释怀了",
                "帮我想 3 个这档节目能做的选题",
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
                if (part.type === "tool-edit_subtitle" && "output" in part && part.output) {
                  const proposal = part.output as SubtitleProposal
                  return <div key={i} className="space-y-2 text-xs">
                    <p>{proposal.text}</p>
                    <Button size="xs" disabled={!onSubtitle} onClick={() => onSubtitle?.(proposal)}>应用字幕</Button>
                  </div>
                }
                if ("output" in part && part.output && typeof part.output === "object" && "taskId" in part.output) {
                  const label = taskLabels[String(part.output.taskId)]
                  if (label) return <p key={i} className="text-xs text-muted-foreground">{label}</p>
                }
                if ((part.type === "tool-propose_clip_replacement" || part.type === "tool-propose_audio" || part.type === "tool-dub_subtitles") && "output" in part) {
                  const candidate = part.output as CandidateRequest | undefined
                  if (candidate && "error" in candidate) return <p key={i}>{String(candidate.error)}</p>
                  if (!candidate?.prompt || (!candidate.clipId && !candidate.audioTrack)) return null
                  const key = `${m.id}-${i}`
                  return (
                    <div key={key} className="space-y-2 rounded-lg border border-border bg-accent/50 p-3 text-xs">
                      <p>{candidate.clipId ? "替换" : "新增"}{candidate.audioTrack === "music" ? "背景音乐 · AI Music V6" : candidate.audioTrack === "voice" ? "人声 · Seed Audio 1.5" : "片段"}建议</p>
                      <p className="text-muted-foreground">{candidate.prompt}</p>
                      {candidate.follow && <p>{candidate.follow === "review" ? "生成 3 张图片并评选" : "生成 1 张图片后继续生成视频"} · 按实际调用计费</p>}
                      {taskLabels[part.toolCallId] && <p>{taskLabels[part.toolCallId]}</p>}
                      <Button size="xs" variant="outline" disabled={!onCandidate || !!generatingCandidate || !!taskLabels[part.toolCallId]}
                        onClick={async () => {
                          if (!onCandidate) return
                          setGeneratingCandidate(key)
                          try {
                            await onCandidate({ ...candidate, toolCallId: part.toolCallId })
                          } finally {
                            setGeneratingCandidate(null)
                          }
                        }}>{generatingCandidate === key ? "生成中…" : "生成候选"}</Button>
                    </div>
                  )
                }
                // 开工调用:一张小卡(制作细节在下面的 todo 卡里)
                const started = extractStart(part)
                if (started) {
                  return (
                    <div
                      key={`${m.id}-${i}`}
                      className="rounded-lg border border-vermilion/30 bg-vermilion/[0.04] px-2.5 py-2 text-[11px] leading-relaxed text-ink"
                    >
                      🎬 开工:{started.input.topic}
                      <span className="ml-1 text-muted-foreground">
                        · 约 {started.input.targetSeconds ?? 60}s
                      </span>
                    </div>
                  )
                }

                const continued = extractContinue(part)
                if (continued) {
                  return (
                    <div
                      key={`${m.id}-${i}`}
                      className="rounded-lg border border-vermilion/30 bg-vermilion/[0.04] px-2.5 py-2 text-[11px] leading-relaxed text-ink"
                    >
                      ▶ 继续:{{ characters: "角色定妆", render: "生成插画", voice: "生成配音" }[continued.input.phase]}
                      {continued.input.feedback && (
                        <span className="ml-1 text-muted-foreground">(按反馈重做:{continued.input.feedback})</span>
                      )}
                    </div>
                  )
                }

                const scenes = extractProposal(part)
                if (scenes) {
                  const key = `${m.id}-${i}`
                  const done = applied.has(key)
                  return (
                    <div key={key} className="rounded-xl border border-border bg-paper p-3">
                      <div className="mb-2 text-[11px] font-medium text-ink">
                        改好的剧本({scenes.length} 幕 ·{" "}
                        {scenes.reduce((n, s) => n + s.lines.length, 0)} 句)
                      </div>
                      <ol className="mb-2.5 space-y-1">
                        {scenes.slice(0, 6).map((s, si) => (
                          <li key={s.id} className="truncate text-[11px] text-muted-foreground">
                            <span className="font-mono text-[10px]">
                              {String(si + 1).padStart(2, "0")}
                            </span>{" "}
                            <span className="text-ink">
                              {s.kind === "hook" ? s.headline || "开场" : s.lines[0]?.text || "(空)"}
                            </span>
                          </li>
                        ))}
                        {scenes.length > 6 && (
                          <li className="text-[10px] text-muted-foreground">
                            …还有 {scenes.length - 6} 幕
                          </li>
                        )}
                      </ol>
                      <button
                        disabled={done}
                        onClick={() => {
                          onApplyProposal(scenes)
                          setApplied((prev) => new Set(prev).add(key))
                        }}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-opacity",
                          done ? "bg-accent text-muted-foreground" : "bg-ink text-paper hover:opacity-90",
                        )}
                      >
                        {done ? (
                          <>
                            <Check className="h-3 w-3" /> 已应用
                          </>
                        ) : (
                          "应用这版剧本"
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

        {chatBusy && (
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            正在思考…
          </div>
        )}
        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-[11px] leading-relaxed text-destructive">
            {error.message || "对话出错"}。若提示未配置密钥,去「设置 → AI 服务」填 API Key。
          </p>
        )}
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <div className="flex items-end gap-2 rounded-xl border border-border bg-paper p-2 focus-within:border-vermilion">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // 中文输入法回车是「确认候选词」,不是「发送」(keydown 早于 compositionend)
              if (e.nativeEvent.isComposing) return
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            placeholder={"想做什么?聊完说「开始」才会开工"}
            className="max-h-32 min-h-6 flex-1 resize-none bg-transparent text-xs leading-relaxed text-ink outline-none placeholder:text-muted-foreground/60 disabled:opacity-60"
          />
          <button
            onClick={submit}
            disabled={!input.trim() || chatBusy}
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
