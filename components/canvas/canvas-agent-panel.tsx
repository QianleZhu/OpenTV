"use client"

// 画布右侧 Agent copilot 侧栏:接真实 Agent 模块(AI SDK useChat 流式对话)。
// 能力:流式对话 / 图片附件 / 停止 / 重新生成 / 新对话 / 模型与思考选择 / 配置(工具·skills)。
// 后端与旧 chat 页共用同一套 API(/api/projects/[id]/chat··· + agent-config + skills)。
// 见 docs/specs/2026-07-24-canvas-dual-form-architecture.md。

import { useCallback, useEffect, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import type { FileUIPart, UIMessage } from "ai"
import { gsap } from "gsap"
import {
  ArrowUp,
  Loader2,
  PanelRightClose,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  X,
  FileText,
  Clapperboard,
  UserRound,
} from "lucide-react"
import { DEFAULT_AGENT_CONFIG, type AgentConfigData } from "@/lib/agent/config"
import { useSession } from "@/lib/auth-client"
import {
  CHAT_MODELS,
  useStickToBottom,
  MessageRow,
  ModelMenu,
  AgentConfigModal,
  ChatSkeleton,
} from "./agent-chat-ui"

type Attachment = FileUIPart & { uploading?: boolean }

const SUGGESTIONS = [
  { icon: FileText, label: "帮我写一版剧本" },
  { icon: Clapperboard, label: "拆成分镜脚本" },
  { icon: UserRound, label: "设计一个角色" },
]

export function CanvasAgentPanel({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [input, setInput] = useState("")
  const [model, setModel] = useState(CHAT_MODELS[0]?.value ?? "gpt-5.1")
  const [thinking, setThinking] = useState(true)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [agentNotice, setAgentNotice] = useState<string | null>(null)
  const [agentConfig, setAgentConfig] = useState<AgentConfigData>(DEFAULT_AGENT_CONFIG)
  const [configOpen, setConfigOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const { scrollerRef, contentRef, scrollToBottom } = useStickToBottom<HTMLDivElement, HTMLDivElement>()

  const { data: session } = useSession()
  const userName = session?.user?.name ?? "你"
  const userImage = session?.user?.image

  const { messages, sendMessage, status, setMessages, stop, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: `/api/projects/${projectId}/chat` }),
    onData: (part) => {
      if (part.type === "data-agent-status") {
        const d = part.data as { kind?: string; attempt?: number; max?: number }
        if (d.kind === "retrying") setAgentNotice(`网络超时,正在重试(${d.attempt}/${d.max})…`)
      }
    },
  })

  const busy = status === "submitted" || status === "streaming"
  const uploading = attachments.some((a) => a.uploading)

  // 保存配置补丁(乐观更新 + 服务端规整回填)
  const saveConfig = useCallback(
    async (patch: Partial<AgentConfigData>) => {
      setAgentConfig((c) => ({ ...c, ...patch }))
      try {
        const r = await fetch(`/api/projects/${projectId}/agent-config`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        })
        if (r.ok) {
          const p = (await r.json()) as { config: AgentConfigData }
          setAgentConfig(p.config)
        }
      } catch {
        /* 保存失败:本地乐观值仍可用 */
      }
    },
    [projectId],
  )

  // 挂载:载入 Agent 配置(初始化模型/思考)
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${projectId}/agent-config`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { config: AgentConfigData }) => {
        if (!alive) return
        setAgentConfig(p.config)
        if (p.config.model) setModel(p.config.model)
        setThinking(p.config.thinking)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [projectId])

  // 挂载:载入默认会话历史(含工具轨迹)
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${projectId}/chat`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { sessionId: string; messages: UIMessage[] }) => {
        if (!alive) return
        setActiveSessionId(p.sessionId)
        if (p.messages.length > 0) {
          setMessages(p.messages)
          requestAnimationFrame(() => requestAnimationFrame(scrollToBottom))
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [projectId, setMessages, scrollToBottom])

  const pickModel = (value: string) => {
    setModel(value)
    void saveConfig({ model: value })
  }
  const pickThinking = (value: boolean) => {
    setThinking(value)
    void saveConfig({ thinking: value })
  }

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
        const res = await fetch(`/api/projects/${projectId}/chat/upload`, { method: "POST", body: form })
        const payload = (await res.json()) as { url?: string; mediaType?: string; filename?: string; error?: string }
        if (!res.ok || !payload.url) throw new Error(payload.error ?? "上传失败")
        setAttachments((prev) =>
          prev.map((a) =>
            a.url === placeholder.url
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
    setAgentNotice(null)
    scrollToBottom()
    void sendMessage({ text: text || "(见附件)", files }, { body: { model, thinking, sessionId: activeSessionId } })
    requestAnimationFrame(() => {
      const bubbles = contentRef.current?.querySelectorAll<HTMLElement>('[data-msg="user"]')
      const last = bubbles?.[bubbles.length - 1]
      if (last) {
        gsap.from(last, { autoAlpha: 0, x: 20, duration: 0.3, ease: "power2.out", clearProps: "opacity,visibility,transform" })
      }
    })
  }

  async function newConversation() {
    if (busy) return
    try {
      const r = await fetch(`/api/projects/${projectId}/chat/sessions`, { method: "POST" })
      const p = (await r.json()) as { sessionId?: string }
      if (p.sessionId) setActiveSessionId(p.sessionId)
    } catch {
      /* 建会话失败:仍清空,可在默认会话开新话题 */
    }
    setMessages([])
    setInput("")
  }

  const lastMsg = messages[messages.length - 1]
  const lastAssistantHasText =
    lastMsg?.role === "assistant" && lastMsg.parts.some((p) => p.type === "text" && p.text.trim().length > 0)
  const showAgentNotice = !!agentNotice && busy && !lastAssistantHasText
  const isEmpty = !loading && messages.length === 0

  return (
    <div className="flex h-full w-full flex-col bg-card">
      {/* header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background ring-1 ring-foreground/[0.03]">
            <Sparkles className="h-4 w-4 text-vermilion" />
          </span>
          <div className="leading-tight">
            <div className="text-sm font-medium text-ink">画布助手</div>
            <div className="text-[11px] text-muted-foreground">Agent · Beta</div>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={newConversation}
            disabled={busy}
            aria-label="新对话"
            title="新对话"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink disabled:opacity-40"
          >
            <SquarePen className="h-4 w-4" />
          </button>
          <button
            onClick={() => setConfigOpen(true)}
            aria-label="Agent 配置"
            title="Agent 配置"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            onClick={onClose}
            aria-label="收起侧栏"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 消息区 */}
      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto">
        <div ref={contentRef} className="flex flex-col gap-5 px-4 py-4">
          {loading ? (
            <ChatSkeleton />
          ) : isEmpty ? (
            <div className="flex flex-col items-center justify-center px-2 pt-10 text-center">
              <div className="relative">
                <div aria-hidden className="absolute inset-0 -z-10 rounded-full bg-vermilion/10 blur-2xl" />
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-background shadow-sm ring-1 ring-foreground/[0.03]">
                  <Sparkles className="h-5 w-5 text-vermilion" strokeWidth={1.75} />
                </div>
              </div>
              <p className="mt-4 text-sm font-medium text-ink">从一句话开始</p>
              <p className="mt-1.5 max-w-[15rem] text-xs leading-relaxed text-muted-foreground">
                说出想法,我会帮你在画布上创作。试试:
              </p>
              <div className="mt-5 flex w-full flex-col gap-2">
                {SUGGESTIONS.map(({ icon: Icon, label }) => (
                  <button
                    key={label}
                    onClick={() => setInput(label)}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-background/60 px-3 py-2.5 text-left text-xs text-foreground/80 transition-colors hover:border-foreground/20 hover:text-ink"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <MessageRow
                key={m.id}
                message={m}
                userImage={userImage}
                userName={userName}
                isLastAssistant={i === messages.length - 1 && m.role === "assistant"}
                busy={busy}
                onRegenerate={() => void regenerate()}
              />
            ))
          )}

          {showAgentNotice && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {agentNotice}
            </div>
          )}
        </div>
      </div>

      {/* composer */}
      <div className="shrink-0 border-t border-border p-3">
        {uploadError && <p className="mb-2 px-1 text-xs text-destructive">{uploadError}</p>}
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((a) => (
              <div key={a.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt={a.filename ?? "附件"} className="h-14 w-14 rounded-lg border border-border object-cover" />
                {a.uploading && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-ink/40">
                    <Loader2 className="h-4 w-4 animate-spin text-paper" />
                  </span>
                )}
                <button
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.url !== a.url))}
                  aria-label="移除附件"
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="rounded-2xl border border-border bg-background px-3 py-2.5 shadow-sm transition-colors focus-within:border-vermilion/60 focus-within:ring-1 focus-within:ring-vermilion/30">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            rows={1}
            placeholder="说点什么…(Enter 发送,Shift+Enter 换行)"
            className="max-h-40 w-full resize-none bg-transparent text-sm text-ink outline-none placeholder:text-muted-foreground/50"
          />
          <div className="mt-1.5 flex items-center justify-between">
            <button
              onClick={() => fileRef.current?.click()}
              aria-label="添加图片"
              title="添加图片"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <Plus className="h-4 w-4" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void attach(e.target.files)
                e.target.value = ""
              }}
            />
            <div className="flex items-center gap-1">
              <ModelMenu value={model} onChange={pickModel} thinking={thinking} onThinkingChange={pickThinking} disabled={busy} />
              {busy ? (
                <button
                  onClick={() => stop()}
                  aria-label="停止"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  onClick={send}
                  disabled={(!input.trim() && attachments.length === 0) || uploading}
                  aria-label="发送"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {configOpen && (
        <AgentConfigModal
          projectId={projectId}
          config={agentConfig}
          onClose={() => setConfigOpen(false)}
          onSave={(patch) => {
            void saveConfig(patch)
            setConfigOpen(false)
          }}
        />
      )}
    </div>
  )
}
