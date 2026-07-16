"use client"

// 规划 Agent 对话页(Claude 级体验):AI SDK useChat 流式对话。
// 能力:模型选择(规范 ID,注册表解析)/图片附件(视觉输入)/停止生成/重新生成/
// 新对话/Markdown 渲染;消息 = 文本气泡 + 工具卡片(todo/内容/工作流/运行)。
// 历史从 GET 端点载入(含工具轨迹),刷新可回放。

import { use, useEffect, useRef, useState } from "react"
import Link from "next/link"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import type { FileUIPart, UIMessage } from "ai"
import {
  ArrowUp,
  BookText,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  ExternalLink,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  SquarePen,
  Workflow,
  X,
} from "lucide-react"
import { chatModelReasoning, modelOptions } from "@/lib/ai/model-registry"
import { useSession } from "@/lib/auth-client"
import { UserAvatar } from "@/components/auth/user-avatar"

const CHAT_MODELS = modelOptions("chat")

type Attachment = FileUIPart & { uploading?: boolean }

export default function AgentChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [input, setInput] = useState("")
  // 初始渲染用确定的默认值(SSR 与首帧客户端一致,避免水合不匹配);
  // 挂载后再从 localStorage 恢复上次选择(见下方 effect)。
  const [model, setModel] = useState(CHAT_MODELS[0]?.value ?? "gpt-5.1")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploadError, setUploadError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const { data: session } = useSession()
  const { messages, sendMessage, status, setMessages, stop, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: `/api/projects/${id}/chat` }),
  })

  // 挂载后恢复上次选的模型;放在 effect 里(而非惰性初始化)以保证 SSR 水合一致。
  useEffect(() => {
    const saved = localStorage.getItem(`chat-model:${id}`)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 一次性恢复持久化选择,SSR 安全所需
    if (saved && CHAT_MODELS.some((m) => m.value === saved)) setModel(saved)
  }, [id])

  const pickModel = (value: string) => {
    setModel(value)
    localStorage.setItem(`chat-model:${id}`, value)
  }

  // 深度思考开关:仅对支持思考的模型有意义,默认开(能力判断在 ModelMenu 内)
  const [thinking, setThinking] = useState(true)

  // 载入历史(含工具轨迹 parts),仅首挂载一次
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${id}/chat`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { messages: UIMessage[] }) => {
        if (alive && p.messages.length > 0) setMessages(p.messages)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, status])

  const busy = status === "submitted" || status === "streaming"
  const uploading = attachments.some((a) => a.uploading)

  async function attach(files: FileList | null) {
    if (!files) return
    setUploadError(null)
    for (const file of Array.from(files)) {
      const placeholder: Attachment = {
        type: "file",
        url: URL.createObjectURL(file),
        mediaType: file.type,
        filename: file.name,
        uploading: true,
      }
      setAttachments((prev) => [...prev, placeholder])
      const form = new FormData()
      form.append("file", file)
      try {
        const res = await fetch(`/api/projects/${id}/chat/upload`, { method: "POST", body: form })
        const payload = (await res.json()) as { url?: string; mediaType?: string; filename?: string; error?: string }
        if (!res.ok || !payload.url) throw new Error(payload.error ?? "上传失败")
        setAttachments((prev) =>
          prev.map((a) =>
            a === placeholder || a.url === placeholder.url
              ? { type: "file", url: payload.url!, mediaType: payload.mediaType ?? file.type, filename: payload.filename }
              : a,
          ),
        )
      } catch (error) {
        setAttachments((prev) => prev.filter((a) => a.url !== placeholder.url))
        setUploadError(error instanceof Error ? error.message : "上传失败")
      }
    }
  }

  function send() {
    const text = input.trim()
    if ((!text && attachments.length === 0) || busy || uploading) return
    const files = attachments
      .filter((a) => !a.uploading)
      .map(({ type, url, mediaType, filename }) => ({ type, url, mediaType, filename }))
    setInput("")
    setAttachments([])
    void sendMessage({ text: text || "(见附件)", files }, { body: { model, thinking } })
  }

  async function newConversation() {
    if (busy) return
    await fetch(`/api/projects/${id}/chat/sessions`, { method: "POST" }).catch(() => {})
    setMessages([])
  }

  return (
    // 与内容/工作流页同款高度模式:min-h-0 flex-1 填充被布局约束的高度,flex-col 分区;
    // overflow-hidden 兜底,只有中间消息区(min-h-0 flex-1 overflow-y-auto)内部滚动,
    // header 与输入框 shrink-0 固定,不随页面滑动。
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* header:标题 + 新对话 */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h1 className="font-heading text-lg font-semibold tracking-tight text-ink">规划 Agent</h1>
            <p className="hidden text-xs text-muted-foreground sm:block">
              说出想法,Agent 会写好剧本、搭好工作流;内容确认后再进生产
            </p>
          </div>
          <button
            onClick={newConversation}
            disabled={busy}
            title="新对话"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:opacity-40"
          >
            <SquarePen className="h-4 w-4" />
            <span className="hidden sm:inline">新对话</span>
          </button>
        </div>

        {/* messages(唯一滚动区;min-h-0 让 flex 子项能收缩并内部滚动) */}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-2xl space-y-6">
            {messages.length === 0 && (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <Sparkles className="h-6 w-6 text-vermilion" />
                <p className="text-sm text-muted-foreground">
                  比如:「帮我做一集斗破苍穹 30 秒快斗,打斗节奏快、特效丰满」
                </p>
              </div>
            )}
            {messages.map((message, index) => (
              <MessageRow
                key={message.id}
                message={message}
                projectId={id}
                userImage={session?.user?.image}
                userName={session?.user?.name ?? "我"}
                isLastAssistant={message.role === "assistant" && index === messages.length - 1}
                busy={busy}
                onRegenerate={() => void regenerate({ body: { model, thinking } })}
              />
            ))}
            {status === "submitted" && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Agent 正在思考…
              </div>
            )}
            {status === "error" && (
              <p className="text-sm text-destructive">这轮对话出错了,请重试。</p>
            )}
          </div>
        </div>

        {/* composer(Claude 式):附件与文本在上,左下加号、右下模型选择+发送。shrink-0 固定不压缩 */}
        <div className="shrink-0 border-t border-border px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-2xl">
            {uploadError && <p className="mb-2 text-xs text-destructive">{uploadError}</p>}

            <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3 shadow-sm focus-within:border-foreground/40">
              {/* 附件预览 chips(框内) */}
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((a, i) => (
                    <div key={i} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={a.url}
                        alt={a.filename ?? "附件"}
                        className={`h-14 w-14 rounded-lg border border-border object-cover ${a.uploading ? "opacity-50" : ""}`}
                      />
                      {a.uploading ? (
                        <Loader2 className="absolute inset-0 m-auto h-4 w-4 animate-spin text-ink" />
                      ) : (
                        <button
                          onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                          aria-label="移除附件"
                          className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-paper"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  // 输入法组合中(选字)的回车不发送:isComposing 为主,keyCode 229 兜 Safari
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                rows={1}
                placeholder="说出你的想法,比如「帮我做一集斗破苍穹 30 秒快斗」…"
                className="max-h-32 min-h-[28px] w-full resize-none bg-transparent px-1 py-1 text-sm leading-relaxed text-ink outline-none placeholder:text-muted-foreground"
              />

              {/* 底部操作行:左加号,右模型+发送 */}
              <div className="flex items-center justify-between">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  hidden
                  onChange={(e) => {
                    void attach(e.target.files)
                    e.target.value = ""
                  }}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  aria-label="添加图片附件"
                  title="添加图片(让 Agent 看参考图/画风)"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink disabled:opacity-30"
                >
                  <Plus className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-1.5">
                  {/* 模型 + 深度思考开关都收进这个菜单(Claude 式) */}
                  <ModelMenu
                    value={model}
                    onChange={pickModel}
                    thinking={thinking}
                    onThinkingChange={setThinking}
                    disabled={busy}
                  />
                  {busy ? (
                    <button
                      onClick={() => void stop()}
                      aria-label="停止生成"
                      title="停止生成"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-ink transition-colors hover:bg-accent"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  ) : (
                    <button
                      onClick={send}
                      disabled={(!input.trim() && attachments.length === 0) || uploading}
                      aria-label="发送"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink text-paper transition-opacity disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
    </div>
  )
}

/* ---------------- 模型选择(Claude 式):输入框内无边框文字触发,向上弹出;
   深度思考开关收进菜单底部(仅支持思考的模型显示),简洁 + 悬浮说明 ---------------- */

function ModelMenu({
  value,
  onChange,
  thinking,
  onThinkingChange,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  thinking: boolean
  onThinkingChange: (v: boolean) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener("pointerdown", onPointerDown)
    return () => window.removeEventListener("pointerdown", onPointerDown)
  }, [open])

  const selected = CHAT_MODELS.find((m) => m.value === value)
  const canThink = chatModelReasoning(value) === "optional"

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-ink disabled:opacity-40"
      >
        <span className="max-w-36 truncate">{selected?.label ?? value}</span>
        {/* 触发器上一枚小灯:思考开启时点亮,状态一眼可见 */}
        {canThink && thinking && <Brain className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute bottom-full right-0 z-40 mb-1.5 w-64 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
          <ul role="listbox" className="flex flex-col">
            {CHAT_MODELS.map((option) => {
              const active = option.value === value
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange(option.value)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                      active ? "text-ink" : "text-foreground/75 hover:bg-accent hover:text-ink"
                    }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {active && <Check className="h-4 w-4 shrink-0 text-vermilion" />}
                  </button>
                </li>
              )
            })}
          </ul>

          {/* 深度思考:仅当前模型支持时出现;整行可点,右侧开关,下方说明 */}
          {canThink && (
            <>
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                onClick={() => onThinkingChange(!thinking)}
                title="开启后模型会先推理再作答,更适合复杂任务(更慢、更耗额度)"
                className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-accent"
              >
                <Brain className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink">深度思考</span>
                  <span className="block text-[11px] leading-snug text-muted-foreground">
                    先推理再作答,更适合复杂任务
                  </span>
                </span>
                {/* 开关(monochrome,Vercel 风格) */}
                <span
                  role="switch"
                  aria-checked={thinking}
                  className={`relative mt-0.5 h-[18px] w-8 shrink-0 rounded-full transition-colors ${thinking ? "bg-ink" : "bg-muted"}`}
                >
                  <span
                    className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-paper shadow-sm transition-all ${thinking ? "left-[15px]" : "left-0.5"}`}
                  />
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------------- 消息渲染:文本(Markdown)+ 附件 + 工具卡片 ---------------- */

function MessageRow({
  message,
  projectId,
  userImage,
  userName,
  isLastAssistant,
  busy,
  onRegenerate,
}: {
  message: UIMessage
  projectId: string
  userImage?: string | null
  userName: string
  isLastAssistant: boolean
  busy: boolean
  onRegenerate: () => void
}) {
  if (message.role === "user") {
    const text = message.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("\n")
    const files = message.parts.filter((p): p is FileUIPart => p.type === "file")
    return (
      <div className="flex justify-end gap-3">
        <div className="flex min-w-0 flex-col items-end gap-2">
          {files.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {files.map((f, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={f.url} alt={f.filename ?? "附件"} className="max-h-40 rounded-xl border border-border object-cover" />
              ))}
            </div>
          )}
          {text && (
            <div className="max-w-full whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm leading-relaxed text-paper">
              {text}
            </div>
          )}
        </div>
        <UserAvatar
          src={userImage}
          alt={userName}
          width={28}
          height={28}
          className="mt-0.5 h-7 w-7 shrink-0 rounded-full border border-border object-cover"
        />
      </div>
    )
  }

  return (
    <div className="group flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-ink">
        <Sparkles className="h-3.5 w-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {message.parts.map((part, i) => {
          if (part.type === "reasoning") {
            const reasoning = part as { text?: string; state?: string }
            if (!reasoning.text?.trim()) return null
            return <ReasoningBlock key={i} text={reasoning.text} streaming={reasoning.state === "streaming"} />
          }
          if (part.type === "text") {
            if (!part.text.trim()) return null
            return <Markdown key={i} text={part.text} />
          }
          if (part.type.startsWith("tool-")) {
            return <ToolCard key={i} part={part as unknown as ToolPart} projectId={projectId} />
          }
          return null
        })}
        {/* 重新生成:仅最后一条 assistant 消息、空闲时可用 */}
        {isLastAssistant && !busy && (
          <button
            onClick={onRegenerate}
            className="inline-flex items-center gap-1 self-start rounded-full px-2 py-1 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-ink group-hover:opacity-100"
          >
            <RotateCcw className="h-3 w-3" /> 重新生成
          </button>
        )}
      </div>
    </div>
  )
}

/// 思考过程(Claude 式):流式时自动展开+呼吸提示,结束后折叠成一行,点击可展开回看
function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = toggled ?? streaming
  return (
    <div className="max-w-[92%] rounded-xl border border-border bg-card/60">
      <button
        onClick={() => setToggled(!open)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-ink"
      >
        <Brain className={`h-3 w-3 ${streaming ? "animate-pulse text-vermilion" : ""}`} />
        {streaming ? "思考中…" : "思考过程"}
        <ChevronRight className={`ml-auto h-3 w-3 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-border/60 px-3 py-2 text-xs leading-relaxed text-foreground/70">
          {text}
        </div>
      )}
    </div>
  )
}

/// assistant 文本:Markdown 渲染(表格/列表/代码,GFM)
function Markdown({ text }: { text: string }) {
  return (
    <div className="max-w-[92%] text-sm leading-relaxed text-ink [&_a]:text-vermilion [&_a]:underline [&_code]:rounded [&_code]:bg-accent [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px] [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_h3]:font-medium [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border [&_pre]:bg-background [&_pre]:p-3 [&_strong]:font-semibold [&_table]:my-2 [&_table]:w-full [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:bg-accent/60 [&_th]:px-2 [&_th]:py-1 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  )
}

type ToolPart = {
  type: string
  state?: string
  input?: unknown
  output?: unknown
}

const TOOL_LABEL: Record<string, string> = {
  plan_todos: "任务清单",
  create_content: "写入内容库",
  update_content: "更新内容",
  instantiate_workflow_preset: "实例化工作流预设",
  build_workflow: "搭建工作流",
  run_workflow: "触发运行",
  read_run_results: "读取运行结果",
}

/// 工具调用 → 卡片:计划清单/内容对象/工作流/运行;失败红字(Agent 通常自愈重试);进行中转圈
function ToolCard({ part, projectId }: { part: ToolPart; projectId: string }) {
  const name = part.type.replace(/^tool-/, "")
  const label = TOOL_LABEL[name] ?? name
  const running = part.state !== "output-available" && part.state !== "output-error"
  const output = (part.state === "output-available" ? part.output : null) as
    | Record<string, unknown>
    | null

  if (output && output.ok === false) {
    return (
      <div className="max-w-[92%] rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
        {label}未成功:{String(output.error ?? "未知错误")}
      </div>
    )
  }

  if (name === "plan_todos") {
    const todos = ((output?.todos ?? (part.input as { todos?: unknown[] } | undefined)?.todos) ??
      []) as { content: string; status: string }[]
    if (todos.length === 0) return null
    return (
      <div className="max-w-[92%] rounded-xl border border-border bg-card p-3 shadow-sm">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground/70">
          <ListChecks className="h-3.5 w-3.5" /> 计划
        </p>
        <ul className="flex flex-col gap-1.5">
          {todos.map((todo, i) => (
            <li key={i} className="flex items-center gap-2 text-sm">
              {todo.status === "completed" ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-sage" />
              ) : todo.status === "in_progress" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-vermilion" />
              ) : (
                <CircleDashed className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className={todo.status === "completed" ? "text-muted-foreground line-through" : "text-ink"}>
                {todo.content}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (output?.ok === true) {
    if (name === "create_content" || name === "update_content") {
      return (
        <ResultCard
          icon={<BookText className="h-3.5 w-3.5" />}
          title={`内容库 · ${String(output.name ?? "已更新")}`}
          href={`/projects/${projectId}/content`}
          linkText="去内容库确认"
        />
      )
    }
    if (name === "instantiate_workflow_preset" || name === "build_workflow") {
      return (
        <ResultCard
          icon={<Workflow className="h-3.5 w-3.5" />}
          title={`工作流 · ${String(output.name ?? "")}(${String(output.nodeCount ?? "?")} 节点)`}
          href={`/projects/${projectId}/workflow?w=${String(output.workflowId ?? "")}`}
          linkText="去画布查看"
        />
      )
    }
    if (name === "run_workflow") {
      return (
        <ResultCard
          icon={<Play className="h-3.5 w-3.5" />}
          title="运行已启动"
          href={`/projects/${projectId}/workflow`}
          linkText="去画布看进度"
        />
      )
    }
    if (name === "read_run_results") {
      const steps = (output.steps ?? []) as { nodeId: string; status: string; media: string[] }[]
      const media = steps.flatMap((s) => s.media)
      return (
        <div className="max-w-[92%] rounded-xl border border-border bg-card p-3 shadow-sm">
          <p className="mb-1.5 text-xs font-medium text-foreground/70">
            运行状态:{String(output.status)}
          </p>
          {media.length > 0 && (
            <ul className="flex flex-col gap-1">
              {media.map((url, i) => (
                <li key={i}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-vermilion hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" /> 产物 {i + 1}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )
    }
  }

  return (
    <div className="inline-flex max-w-[92%] items-center gap-1.5 self-start rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground">
      {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 text-sage" />}
      {label}
    </div>
  )
}

function ResultCard({
  icon,
  title,
  href,
  linkText,
}: {
  icon: React.ReactNode
  title: string
  href: string
  linkText: string
}) {
  return (
    <div className="flex max-w-[92%] items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm">
      <p className="flex min-w-0 items-center gap-1.5 truncate text-sm text-ink">
        {icon}
        <span className="truncate">{title}</span>
      </p>
      <Link
        href={href}
        className="shrink-0 text-xs text-vermilion transition-opacity hover:opacity-80"
      >
        {linkText} →
      </Link>
    </div>
  )
}
