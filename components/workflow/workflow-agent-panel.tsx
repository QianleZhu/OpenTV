"use client"

import { Button } from "@/components/ui/button"
import type { CandidateRequest } from "@/lib/workflow/edit-candidate"
import type { VoiceLine } from "@/lib/workflow/voice-lines"

// 左栏 = 纯对话。整个制作流程由对话驱动:
//
//   聊想法 → 聊成熟 → Agent 调 start_production → 客户端看到工具调用,
//   自动去请求 /generate(NDJSON)→ todo 卡片按服务端发来的计划逐项点亮 → 做完继续聊着改
//
// 没有表单、没有「一键生成」按钮 —— 对话本身就是入口(v0 的模式)。
//
// ## 为什么开工是「客户端看到工具调用后自己去请求」
// 聊天流不该被一个几分钟的管线占着;而且制作进度要有自己完整的流(plan/step/逐图逐句)。
// Agent 的工具只负责「确认参数」,真正的执行走 /generate —— 和 propose_scenes
// 「Agent 提议、客户端执行」是同一个原则。
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import type { UIMessage } from "ai"
import { ArrowUp, Check, Loader2 } from "lucide-react"
import { BrandMark } from "@/components/brand-mark"
import { cn } from "@/lib/utils"
import { sceneSchema, type Character, type Scene } from "@/lib/video-dsl/schema"
import { useNdjsonRun } from "./use-ndjson-run"
import { ProductionCard, initialProduction, type ProductionState } from "./production-card"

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

/* ── 制作事件(服务端 NDJSON;类型与 lib/workflow/graph.ts 的 PipelineEvent 对应,
     客户端独立声明以免把 server-only 模块拖进 bundle)── */

type ProdEvent =
  | { type: "plan"; steps: { id: string; label: string }[] }
  | { type: "step"; id: string; status: "active" }
  | { type: "phase"; phase: string }
  | { type: "phaseDone"; phase: string; next: string | null }
  | { type: "stage"; stage: string; message: string }
  | { type: "scenes"; scenes: Scene[]; message: string }
  | { type: "characters"; characters: Character[]; message: string }
  | { type: "characterSheet"; characterId: string; url: string }
  | { type: "image"; sceneId: string; url: string }
  | ({ type: "voice" } & VoiceLine)
  | { type: "saved"; version: string }
  | { type: "warn"; message: string }
  | { type: "done"; scenes: Scene[]; characters: Character[] }
  | { type: "error"; message: string }

// 在制作对话中显示初稿建议及选中片段的定向替换建议。
export function WorkflowAgentPanel({
  projectId,
  episodeId,
  initialMessages,
  onApplyScenes,
  onApplyProposal,
  onVoice,
  onSceneImage,
  onCharacters,
  onCharacterSheet,
  onSaved,
  onRunningChange,
  onCandidate,
  selectedClipId,
  beforeTargetedChat,
}: {
  projectId: string
  episodeId: string
  /// 服务端读出来的历史 —— 「切会话 = 切集」,每集自带自己的对话
  initialMessages: UIMessage[]
  onApplyScenes: (scenes: Scene[]) => void
  onApplyProposal: (scenes: Scene[]) => void
  onVoice: (voice: VoiceLine) => void
  onSceneImage: (sceneId: string, url: string) => void
  onCharacters: (characters: Character[]) => void
  onCharacterSheet: (characterId: string, url: string) => void
  onSaved: (version: string) => void
  onRunningChange: (running: boolean) => void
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

  /* ── 制作 ── */

  const run = useNdjsonRun()
  const [prod, setProd] = useState<ProductionState>(initialProduction)
  const [prodTopic, setProdTopic] = useState("")

  /// 这次请求跑的段("all" = 全自动)。分段模式下 phaseDone 是否进入等确认要看它。
  const requestPhaseRef = useRef<string>("all")

  const runPhase = useCallback(
    (requestPhase: string, body: Record<string, unknown>) => {
      if (run.running) return
      requestPhaseRef.current = requestPhase
      // 继续下一段时不清空 completedPhases —— todo 卡片要跨请求保住已完成的勾
      setProd((p) =>
        requestPhase === "script" || requestPhase === "all"
          ? { ...initialProduction }
          : { ...p, awaitingNext: null, error: null, done: false },
      )
      onRunningChange(true)
      void run
        .start(
          `/api/projects/${projectId}/episodes/${episodeId}/generate`,
          { ...body, phase: requestPhase },
          (event: ProdEvent) => {
            switch (event.type) {
              case "plan":
                setProd((p) => ({ ...p, steps: event.steps }))
                break
              case "phase":
                setProd((p) => ({ ...p, awaitingNext: null }))
                break
              case "phaseDone":
                setProd((p) => {
                  const completedPhases = [...p.completedPhases, event.phase]
                  if (event.next === null) return { ...p, completedPhases, done: true, message: null }
                  // 分段模式(这次只跑了一段):停下等确认;全自动:继续跑,不进等待态
                  return requestPhaseRef.current === "all"
                    ? { ...p, completedPhases }
                    : { ...p, completedPhases, awaitingNext: event.next, message: null }
                })
                break
              case "step":
                setProd((p) => ({ ...p, activeId: event.id, message: null }))
                break
              case "stage":
                setProd((p) => ({ ...p, message: event.message }))
                break
              case "scenes":
                onApplyScenes(event.scenes)
                break
              case "characters":
                onCharacters(event.characters)
                break
              case "characterSheet":
                onCharacterSheet(event.characterId, event.url)
                break
              case "image":
                onSceneImage(event.sceneId, event.url)
                break
              case "voice":
                onVoice(event)
                break
              case "saved":
                onSaved(event.version)
                break
              case "warn":
                setProd((p) => ({ ...p, warnings: [...p.warnings, event.message] }))
                break
              case "error":
                setProd((p) => ({ ...p, error: event.message }))
                break
              case "done":
                // 这里的 done 是「这次请求做完了」,不等于整条管线完成 ——
                // 卡片的完成态由 phaseDone(next=null) 决定
                onApplyScenes(event.scenes)
                onCharacters(event.characters)
                break
            }
          },
        )
        .finally(() => onRunningChange(false))
    },
    [
      run,
      projectId,
      episodeId,
      onApplyScenes,
      onCharacters,
      onCharacterSheet,
      onSceneImage,
      onVoice,
      onSaved,
      onRunningChange,
    ],
  )

  const startProduction = useCallback(
    (start: StartInput) => {
      setProdTopic(start.topic)
      runPhase(start.mode === "auto" ? "all" : "script", {
        topic: start.topic,
        extra: start.extra,
        targetSeconds: start.targetSeconds ?? 60,
      })
    },
    [runPhase],
  )

  const continueProduction = useCallback(
    (input: ContinueInput) => {
      runPhase(input.phase, input.feedback ? { feedback: input.feedback } : {})
    },
    [runPhase],
  )

  // Agent 调了 start_production → 自动开工。
  // 两道防重:① 历史消息里的旧调用不算(刷新回来不能把上一次的制作再跑一遍);
  // ② 同一个 toolCallId 只触发一次。
  const initialIds = useMemo(() => new Set(initialMessages.map((m) => m.id)), [initialMessages])
  const firedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (chatBusy || run.running) return // 等这轮流式收完再看,免得拿到半截 input
    for (const m of messages) {
      if (m.role !== "assistant" || initialIds.has(m.id)) continue
      for (const part of m.parts) {
        const started = extractStart(part)
        const continued = started ? null : extractContinue(part)
        if (!started && !continued) continue
        const key = (started?.callId || continued?.callId) ?? m.id
        if (firedRef.current.has(key)) continue
        firedRef.current.add(key)
        // 推迟到微任务:开工会同步 setState(制作卡片状态),React 的 lint 规则
        // 不允许在 effect 体里直接做;firedRef 已经防重,推迟不改变语义。
        const fire = started
          ? () => startProduction(started.input)
          : () => continueProduction(continued!.input)
        queueMicrotask(fire)
        return
      }
    }
  }, [messages, chatBusy, run.running, initialIds, startProduction, continueProduction])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, prod])

  // 选中片段先落库，服务端才能给 Agent 确定的替换目标。
  async function submit() {
    const text = input.trim()
    if (!text || chatBusy || run.running) return
    if (onCandidate && beforeTargetedChat && !await beforeTargetedChat()) return
    setInput("")
    // 不带文档:服务端按 episodeId 自己从库里读现状,比前端传更可靠
    void sendMessage({ text }, { body: { selectedClipId, timeline: !!onCandidate } })
  }

  const showProduction = prod.steps !== null || run.running || prodTopic !== ""

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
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
                if ((part.type === "tool-propose_clip_replacement" || part.type === "tool-propose_audio" || part.type === "tool-dub_subtitles") && "output" in part) {
                  const candidate = part.output as CandidateRequest | undefined
                  if (candidate && "error" in candidate) return <p key={i}>{String(candidate.error)}</p>
                  if (!candidate?.prompt || (!candidate.clipId && !candidate.audioTrack)) return null
                  const key = `${m.id}-${i}`
                  return (
                    <div key={key} className="space-y-2 rounded-lg border border-border bg-accent/50 p-3 text-xs">
                      <p>{candidate.clipId ? "替换" : "新增"}{candidate.audioTrack === "music" ? "背景音乐 · AI Music V6" : candidate.audioTrack === "voice" ? "人声 · Seed Audio 1.5" : "片段"}建议</p>
                      <p className="text-muted-foreground">{candidate.prompt}</p>
                      <Button size="xs" variant="outline" disabled={!onCandidate || !!generatingCandidate}
                        onClick={async () => {
                          if (!onCandidate) return
                          setGeneratingCandidate(key)
                          try {
                            await onCandidate(candidate)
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

        {/* 制作进度(todo)。挂在消息流末尾,时间线上跟着「开工」那条走 */}
        {showProduction && (
          <ProductionCard
            state={prod}
            running={run.running}
            topic={prodTopic}
            onStop={run.stop}
            // 「继续」= 发一条聊天消息,由 Agent 调 continue_production —— 和打字同一条路,
            // Agent 因此始终知道进行到哪了(它的上下文里有这轮确认)
            onContinue={() => {
              if (prod.awaitingNext === "voice") runPhase("voice", {})
              else void sendMessage({ text: "可以,继续下一步" })
            }}
          />
        )}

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
            disabled={run.running}
            placeholder={run.running ? "制作中…做完再聊" : "想做什么?聊完说「开始」才会开工"}
            className="max-h-32 min-h-6 flex-1 resize-none bg-transparent text-xs leading-relaxed text-ink outline-none placeholder:text-muted-foreground/60 disabled:opacity-60"
          />
          <button
            onClick={submit}
            disabled={!input.trim() || chatBusy || run.running}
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
