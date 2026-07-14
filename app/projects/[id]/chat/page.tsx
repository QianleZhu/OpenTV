"use client"

import { use, useState, useRef, useEffect } from "react"
import Link from "next/link"
import { Sparkles, ArrowUp, SlidersHorizontal, Brain, ArrowRight } from "lucide-react"
import { CHAT_HISTORY, getProject, type ChatMessage } from "@/lib/project-data"
import { AgentConfigDialog } from "@/components/project/agent-config-dialog"

export default function AgentChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const project = getProject(id)
  const [messages, setMessages] = useState<ChatMessage[]>(CHAT_HISTORY)
  const [input, setInput] = useState("")
  const [showConfig, setShowConfig] = useState(false)
  const [thinking, setThinking] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, thinking])

  function send() {
    if (!input.trim()) return
    const userMsg: ChatMessage = { id: `u${Date.now()}`, role: "user", content: input.trim() }
    setMessages((m) => [...m, userMsg])
    setInput("")
    setThinking(true)
    setTimeout(() => {
      setThinking(false)
      setMessages((m) => [
        ...m,
        {
          id: `a${Date.now()}`,
          role: "agent",
          content: "我顺着这条线又想了一集,和前作呼应,片尾照样留钩子:",
          thinking: ["回看这条线已讲到的人物与钩子", "核对史实细节", "为这集设计一个新的悬念"],
          inspirations: [{ ep: "10", role: "赵云", angle: "汉水空营 · 一身是胆的最后一战" }],
        },
      ])
    }, 1600)
  }

  return (
    <div className="flex flex-1 lg:h-screen">
      {/* chat column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h1 className="font-heading text-lg font-semibold tracking-tight text-ink">Agent 对话 · {project.name}</h1>
            <p className="hidden text-xs text-muted-foreground sm:block">和策划 Agent 聊出下一集,选中即可送进工作流</p>
          </div>
          <button
            onClick={() => setShowConfig(true)}
            className="inline-flex items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Agent 配置
          </button>
        </div>

        {/* messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-2xl space-y-6">
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} projectId={id} />
            ))}
            {thinking && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Brain className="h-4 w-4 animate-pulse text-muted-foreground" />
                Agent 正在思考下一集…
              </div>
            )}
          </div>
        </div>

        {/* composer */}
        <div className="border-t border-border px-4 py-4 sm:px-6">
          <div className="mx-auto flex max-w-2xl items-end gap-2 rounded-xl border border-border bg-card p-2.5 shadow-sm focus-within:border-foreground/40">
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
              placeholder="说出你的想法,比如「再往下讲三集,每集留个钩子」…"
              className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed text-ink outline-none placeholder:text-muted-foreground"
            />
            <button
              onClick={send}
              disabled={!input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink text-paper transition-opacity disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* config dialog */}
      <AgentConfigDialog open={showConfig} onClose={() => setShowConfig(false)} />
    </div>
  )
}

function MessageBubble({ message, projectId }: { message: ChatMessage; projectId: string }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm leading-relaxed text-paper">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
        <Sparkles className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        {message.thinking && (
          <div className="mb-2 rounded-xl border border-border bg-card/60 p-3">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
              <Brain className="h-3 w-3" /> 思考过程
            </p>
            <ul className="space-y-1">
              {message.thinking.map((t, i) => (
                <li key={i} className="flex gap-2 text-xs leading-relaxed text-foreground/70">
                  <span className="text-muted-foreground">·</span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-sm leading-relaxed text-foreground/90">{message.content}</p>

        {message.inspirations && (
          <div className="mt-3 space-y-2">
            {message.inspirations.map((ins) => (
              <div
                key={ins.ep}
                className="group flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent font-heading text-sm font-semibold tracking-tight text-ink">
                  {ins.ep}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">
                    {ins.role} · EP.{ins.ep}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{ins.angle}</p>
                </div>
                <Link
                  href={`/projects/${projectId}/workflow`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink px-3 py-1.5 text-xs text-paper opacity-0 transition-opacity group-hover:opacity-100"
                >
                  送进工作流 <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
