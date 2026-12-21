"use client"

// 画布 Agent 侧栏的展示组件集合:从旧 chat 页搬运并适配窄侧栏。
// 含:贴底跟随 hook、消息渲染(文本 Markdown / 思考 / 工具卡片)、模型菜单、配置弹窗、骨架屏。
// 与旧页面的差异:去掉指向已删旧路由(/projects/[id]/*)的跳转链接;工具结果卡改为纯展示。

import { memo, useCallback, useEffect, useRef, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { AnimatePresence, motion } from "motion/react"
import { gsap } from "gsap"
import type { FileUIPart, UIMessage } from "ai"
import {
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
  SlidersHorizontal,
  RotateCcw,
  Workflow,
  Wrench,
  X,
} from "lucide-react"
import { chatModelReasoning, modelOptions } from "@/lib/ai/model-registry"
import {
  AGENT_TOOL_CATALOG,
  INSTRUCTIONS_MAXLEN,
  MAX_TURNS_RANGE,
  TEMPERATURE_RANGE,
  type AgentConfigData,
  type AgentToolName,
} from "@/lib/agent/config"
import { BrandMark } from "@/components/brand-mark"
import { cn } from "@/lib/utils"
import { UserAvatar } from "@/components/auth/user-avatar"

export const CHAT_MODELS = modelOptions("chat")

/// 贴底跟随:内容增高时若处于跟随态即贴到底;用户上滑立即脱离,滚回底部 64px 内自动续上。
export function useStickToBottom<S extends HTMLElement, C extends HTMLElement>() {
  const scrollerRef = useRef<S>(null)
  const contentRef = useRef<C>(null)
  const pinnedRef = useRef(true)
  const boundRef = useRef<{ s: S | null; c: C | null }>({ s: null, c: null })
  const cleanupRef = useRef<(() => void) | null>(null)

  const scrollToBottom = useCallback(() => {
    pinnedRef.current = true
    const el = scrollerRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  useEffect(() => {
    const scroller = scrollerRef.current
    const content = contentRef.current
    if (boundRef.current.s === scroller && boundRef.current.c === content) return

    cleanupRef.current?.()
    cleanupRef.current = null
    boundRef.current = { s: scroller, c: content }
    if (!scroller || !content) return

    scroller.style.setProperty("overflow-anchor", "none")

    const ro = new ResizeObserver(() => {
      if (pinnedRef.current) scroller.scrollTop = scroller.scrollHeight
    })
    ro.observe(content)

    let lastTop = scroller.scrollTop
    const onScroll = () => {
      const top = scroller.scrollTop
      const goingUp = top < lastTop - 1
      lastTop = top
      if (goingUp) {
        pinnedRef.current = false
        return
      }
      const distance = scroller.scrollHeight - top - scroller.clientHeight
      if (distance <= 64 && !pinnedRef.current) {
        pinnedRef.current = true
        scroller.scrollTop = scroller.scrollHeight
      }
    }
    scroller.addEventListener("scroll", onScroll, { passive: true })

    cleanupRef.current = () => {
      ro.disconnect()
      scroller.removeEventListener("scroll", onScroll)
    }
  })

  useEffect(() => () => cleanupRef.current?.(), [])

  return { scrollerRef, contentRef, scrollToBottom }
}

/* ---------------- 模型菜单(向上弹出,含深度思考开关) ---------------- */

export function ModelMenu({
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
        className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-ink disabled:opacity-40"
      >
        <span className="max-w-28 truncate">{selected?.label ?? value}</span>
        {canThink && thinking && <Brain className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute bottom-full right-0 z-40 mb-1.5 w-60 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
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

export function MessageRow({
  message,
  userImage,
  userName,
  isLastAssistant,
  busy,
  onRegenerate,
  onFocusNode,
}: {
  message: UIMessage
  userImage?: string | null
  userName: string
  isLastAssistant: boolean
  busy: boolean
  onRegenerate: () => void
  onFocusNode?: (nodeId: string) => void
}) {
  if (message.role === "user") {
    const text = message.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("\n")
    const files = message.parts.filter((p): p is FileUIPart => p.type === "file")
    return (
      <div data-msg="user" className="flex justify-end gap-2.5">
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
            <div className="max-w-full whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm leading-relaxed text-paper">
              {text}
            </div>
          )}
        </div>
        <UserAvatar
          src={userImage}
          alt={userName}
          width={26}
          height={26}
          className="mt-0.5 h-6.5 w-6.5 shrink-0 rounded-full border border-border object-cover"
        />
      </div>
    )
  }

  return (
    <div className="group flex gap-2.5">
      {/* 助手头像用真品牌标(V 字标),不是 lucide 的 Sparkles —— 那是装饰图标 */}
      <span className="mt-0.5 flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-ink">
        <BrandMark className="h-3 w-3" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {/* 这条助手消息还没有任何能渲染的东西(刚建出来、正文没到)→ 就地显示「在想」。
            **不能在外面另起一行** —— 那样会出现两个头像:一个属于这条空消息,
            一个属于外面那个提示块(踩过) */}
        {isLastAssistant && busy && !hasRenderableParts(message) && (
          <div className="pt-1">
            <ThinkingDots />
          </div>
        )}
        {message.parts.map((part, i) => {
          if (part.type === "reasoning") {
            const reasoning = part as {
              text?: string
              state?: string
              providerMetadata?: { anthropic?: { signature?: string } }
            }
            if (reasoning.text?.trim()) {
              return <ReasoningBlock key={i} text={reasoning.text} streaming={reasoning.state === "streaming"} />
            }
            const hasSignature = typeof reasoning.providerMetadata?.anthropic?.signature === "string"
            if (reasoning.state === "streaming" && !hasSignature) return null
            return <ReasoningWithheld key={i} />
          }
          if (part.type === "text") {
            if (!part.text.trim()) return null
            const st = (part as { state?: string }).state
            const streamingText = st ? st === "streaming" : isLastAssistant && busy
            return <Markdown key={i} text={part.text} streaming={streamingText} />
          }
          // 工具详情按需展开，提取节点 ID 提供画布定位入口，并明确区分已保存与冲突/失败状态。
          if (part.type === "data-canvas-tool") {
            const data = part.data as { name: string; output: unknown; failed: boolean }
            const labels: Record<string, string> = {
              canvas_describe: "画布摘要", canvas_search: "查找节点", canvas_read: "读取节点",
              canvas_get_edges: "读取连线", canvas_validate: "校验画布", canvas_apply: "修改画布",
              node_get_tools: "节点能力", node_call: "读取节点函数", asset_list: "项目素材",
              model_list: "模型能力", plan_todos: "任务清单", self_check: "自检核对",
              submit_plan: "提交计划", ask_user: "请求确认", read_skill: "读取技巧",
            }
            const out = (data.output && typeof data.output === "object" ? data.output : null) as Record<string, unknown> | null
            const rawText = JSON.stringify(data.output ?? "")
            const isConflict = data.failed && (rawText.includes("STALE_CONTENT") || rawText.includes("冲突"))
            const badge = data.failed ? (isConflict ? "冲突" : "失败") : data.name === "canvas_apply" ? "已保存" : "完成"
            const nodeIds: string[] = []
            if (out?.refs && typeof out.refs === "object") {
              for (const val of Object.values(out.refs as Record<string, unknown>)) {
                if (typeof val === "string") nodeIds.push(val)
              }
            }
            if (typeof out?.id === "string") nodeIds.push(out.id)
            const uniqueIds = Array.from(new Set(nodeIds)).slice(0, 6)
            return (
              <details key={i} className="rounded-lg border border-border bg-background/60 p-2 text-xs">
                <summary className="flex cursor-pointer items-center justify-between gap-2">
                  <span>{labels[data.name] ?? data.name}</span>
                  <span className={cn(
                    "rounded px-1.5 py-0.5 text-[10px]",
                    data.failed ? "bg-destructive/10 text-destructive" : "bg-accent text-muted-foreground",
                  )}>
                    {badge}
                  </span>
                </summary>
                {onFocusNode && uniqueIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {uniqueIds.map(nid => (
                      <button
                        key={nid}
                        type="button"
                        onClick={() => onFocusNode(nid)}
                        className="rounded border border-border bg-card px-2 py-0.5 text-[11px] text-vermilion hover:bg-accent"
                      >
                        定位 {nid.slice(0, 8)}
                      </button>
                    ))}
                  </div>
                )}
                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
                  {JSON.stringify(data.output, null, 2)}
                </pre>
              </details>
            )
          }
          if (part.type.startsWith("tool-")) {
            return <ToolCard key={i} part={part as unknown as ToolPart} />
          }
          return null
        })}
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

function reasoningSummary(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return "思考过程"
  const firstLine = trimmed.split("\n")[0].trim()
  if (!firstLine) return "思考过程"
  if (firstLine.length > 40) return firstLine.slice(0, 40) + "…"
  return trimmed.length > firstLine.length ? firstLine + "…" : firstLine
}

function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  const [toggled, setToggled] = useState<boolean | null>(null)
  const isOpen = toggled ?? streaming
  const { scrollerRef, contentRef } = useStickToBottom<HTMLDivElement, HTMLDivElement>()

  return (
    <div className="my-2 max-w-full">
      <button
        onClick={() => setToggled(!isOpen)}
        className="group flex w-full items-center gap-2 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-ink focus:outline-none"
      >
        <Brain className={`h-4 w-4 shrink-0 ${streaming ? "animate-pulse text-vermilion" : ""}`} />
        <span className="truncate text-left">{streaming ? "思考中…" : reasoningSummary(text)}</span>
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-300 ease-out ${
            isOpen ? "rotate-90 opacity-100" : "opacity-50 group-hover:opacity-100"
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            className="overflow-hidden"
          >
            <div
              ref={scrollerRef}
              className="ml-[7px] mt-1.5 max-h-[50vh] overflow-y-auto whitespace-pre-wrap border-l-2 border-border py-1 pl-4 text-[13px] leading-relaxed text-muted-foreground"
            >
              <div ref={contentRef}>{text}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ReasoningWithheld() {
  return (
    <div
      title="模型已启用深度思考(思考签名可证),但当前供应商未返回思考正文。想查看完整思考过程,可切换到 DeepSeek V4.1 Flash 或 Gemini 3.8 Flash。"
      className="my-2 flex w-fit cursor-help items-center gap-2 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-ink"
    >
      <Brain className="h-4 w-4 shrink-0 opacity-80" />
      <span>已深度思考 · 该模型不返回思考正文</span>
    </div>
  )
}

const MARKDOWN_PROSE =
  "max-w-full text-sm leading-relaxed text-ink [&_a]:text-vermilion [&_a]:underline [&_code]:rounded [&_code]:bg-accent [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px] [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_h3]:font-medium [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border [&_pre]:bg-background [&_pre]:p-3 [&_strong]:font-semibold [&_table]:my-2 [&_table]:w-full [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:bg-accent/60 [&_th]:px-2 [&_th]:py-1 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5"

const REMARK = [remarkGfm]
const STREAM_REVEAL_MS = 600

const SettledMarkdown = memo(function SettledMarkdown({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={REMARK}>{content}</ReactMarkdown>
})

function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const [visibleText, setVisibleText] = useState(text)
  const latestTextRef = useRef(text)
  const visibleTextRef = useRef(text)
  const markdownRef = useRef<HTMLDivElement>(null)
  const lastAnimatedTextRef = useRef(text)
  const seenElementsRef = useRef(new WeakSet<HTMLElement>())

  useEffect(() => {
    latestTextRef.current = text
  }, [text])

  useEffect(() => {
    if (!streaming) return
    const timer = setInterval(() => {
      const next = latestTextRef.current
      if (next === visibleTextRef.current) return
      visibleTextRef.current = next
      setVisibleText(next)
    }, STREAM_REVEAL_MS)
    return () => clearInterval(timer)
  }, [streaming])

  const renderedText = streaming && text.startsWith(visibleText) ? visibleText : text

  useEffect(() => {
    const el = markdownRef.current
    const previousText = lastAnimatedTextRef.current
    const nextText = renderedText

    if (!el || !streaming || nextText.length <= previousText.length || !nextText.startsWith(previousText)) {
      lastAnimatedTextRef.current = nextText
      if (el) {
        for (const item of markdownAnimationTargets(el)) {
          seenElementsRef.current.add(item)
        }
      }
      return
    }

    const blocks = markdownAnimationTargets(el)
    const freshBlocks = blocks.filter((item) => !seenElementsRef.current.has(item))

    if (freshBlocks.length > 0) {
      gsap.killTweensOf(freshBlocks)
      gsap.fromTo(
        freshBlocks,
        { autoAlpha: 0, y: 8 },
        { autoAlpha: 1, y: 0, duration: 0.34, ease: "power3.out", overwrite: "auto", stagger: 0.035, clearProps: "opacity,visibility,transform" },
      )
    } else {
      const lastBlock = blocks.at(-1)
      if (lastBlock) {
        gsap.killTweensOf(lastBlock)
        gsap.fromTo(lastBlock, { autoAlpha: 0.92 }, { autoAlpha: 1, duration: 0.18, ease: "power1.out", overwrite: "auto", clearProps: "opacity,visibility" })
      }
    }

    for (const item of blocks) {
      seenElementsRef.current.add(item)
    }
    lastAnimatedTextRef.current = nextText
  }, [renderedText, streaming])

  return (
    <div ref={markdownRef} className={MARKDOWN_PROSE}>
      <SettledMarkdown content={renderedText} />
    </div>
  )
}

function markdownAnimationTargets(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("p, li, pre, table, blockquote, h1, h2, h3"))
}

type ToolPart = {
  type: string
  state?: string
  input?: unknown
  output?: unknown
}

const TOOL_LABEL: Record<string, string> = {
  plan_todos: "任务清单",
  upsert_content: "写入/更新内容库",
  create_content: "写入内容库",
  update_content: "更新内容",
  instantiate_workflow_preset: "实例化工作流预设",
  build_workflow: "搭建工作流",
  run_workflow: "触发运行",
  read_run_results: "读取运行结果",
}

/// 工具卡外壳:出现时轻微入场
function ToolCard({ part }: { part: ToolPart }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.firstElementChild
    if (el) {
      gsap.from(el, { autoAlpha: 0, y: 6, duration: 0.3, ease: "power2.out", clearProps: "opacity,visibility,transform" })
    }
  }, [])
  return (
    <div ref={ref} className="contents">
      <ToolCardBody part={part} />
    </div>
  )
}

function ToolCardBody({ part }: { part: ToolPart }) {
  const name = part.type.replace(/^tool-/, "")
  const label = TOOL_LABEL[name] ?? name
  const running = part.state !== "output-available" && part.state !== "output-error"
  const output = (part.state === "output-available" ? part.output : null) as Record<string, unknown> | null

  if (output && output.ok === false) {
    return (
      <div className="max-w-full rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
        {label}未成功:{String(output.error ?? "未知错误")}
      </div>
    )
  }

  if (name === "plan_todos") {
    const todos = ((output?.todos ?? (part.input as { todos?: unknown[] } | undefined)?.todos) ?? []) as {
      content: string
      status: string
    }[]
    if (todos.length === 0) return null
    return (
      <div className="max-w-full rounded-xl border border-border bg-card p-3 shadow-sm">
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
    if (name === "upsert_content" || name === "create_content" || name === "update_content") {
      return <ResultCard icon={<BookText className="h-3.5 w-3.5" />} title={`内容库 · ${String(output.name ?? "已更新")}`} />
    }
    if (name === "instantiate_workflow_preset" || name === "build_workflow") {
      return (
        <ResultCard
          icon={<Workflow className="h-3.5 w-3.5" />}
          title={`工作流 · ${String(output.name ?? "")}(${String(output.nodeCount ?? "?")} 节点)`}
        />
      )
    }
    if (name === "run_workflow") {
      return <ResultCard icon={<Play className="h-3.5 w-3.5" />} title="运行已启动" />
    }
    if (name === "read_run_results") {
      const steps = (output.steps ?? []) as { nodeId: string; status: string; media: string[] }[]
      const media = steps.flatMap((s) => s.media)
      return (
        <div className="max-w-full rounded-xl border border-border bg-card p-3 shadow-sm">
          <p className="mb-1.5 text-xs font-medium text-foreground/70">运行状态:{String(output.status)}</p>
          {media.length > 0 && (
            <ul className="flex flex-col gap-1">
              {media.map((url, i) => (
                <li key={i}>
                  <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-vermilion hover:underline">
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
    <div className="inline-flex max-w-full items-center gap-1.5 self-start rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground">
      {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 text-sage" />}
      {label}
    </div>
  )
}

/// 工具结果卡(纯展示):画布形态下旧的「去内容库/去画布」路由已删,故不再带跳转链接。
function ResultCard({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex max-w-full items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm">
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 truncate text-sm text-ink">{title}</span>
    </div>
  )
}

/* ---------------- 配置弹窗:常规 / 工具 / 知识库 / 技巧库 ---------------- */

type ConfigTab = "general" | "tools" | "knowledge"

export function AgentConfigModal({
  config,
  onClose,
  onSave,
}: {
  config: AgentConfigData
  onClose: () => void
  onSave: (patch: Partial<AgentConfigData>) => void
}) {
  const [tab, setTab] = useState<ConfigTab>("general")
  const [instructions, setInstructions] = useState(config.instructions)
  const [temperature, setTemperature] = useState(config.temperature)
  const [maxTurns, setMaxTurns] = useState(config.maxTurns)
  const [tools, setTools] = useState<AgentToolName[]>(config.tools)

  const toggleTool = (name: AgentToolName) =>
    setTools((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]))

  const tabs: { id: ConfigTab; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: "general", label: "常规", icon: SlidersHorizontal },
    { id: "tools", label: "工具", icon: Wrench },
    { id: "knowledge", label: "知识库", icon: BookText },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden />
      <div className="relative z-10 flex h-[30rem] max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="font-heading text-base font-semibold tracking-tight text-ink">Agent 配置</h2>
          <button onClick={onClose} aria-label="关闭" className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <nav className="w-40 shrink-0 space-y-1 border-r border-border bg-background/60 p-2">
            {tabs.map((t) => {
              const active = tab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                    active ? "bg-ink text-paper" : "text-muted-foreground hover:bg-accent hover:text-ink",
                  )}
                >
                  <t.icon className="h-4 w-4 shrink-0" />
                  {t.label}
                </button>
              )
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === "general" && (
              <div className="space-y-5">
                <div>
                  <label className="mb-1 block text-sm font-medium text-ink">自定义指令 / 人设</label>
                  <p className="mb-1.5 text-xs text-muted-foreground">拼进系统提示词,给本项目 Agent 定风格 / 口吻 / 硬约束。</p>
                  <textarea
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value.slice(0, INSTRUCTIONS_MAXLEN))}
                    rows={4}
                    placeholder="例如:始终用热血中二的网文语气;每集结尾必须留一个悬念钩子。"
                    className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-foreground/40"
                  />
                  <p className="mt-1 text-right text-[11px] text-muted-foreground">
                    {instructions.length}/{INSTRUCTIONS_MAXLEN}
                  </p>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-sm font-medium text-ink">温度</label>
                    <span className="font-mono text-xs text-muted-foreground">{temperature.toFixed(1)}</span>
                  </div>
                  <p className="mb-1.5 text-xs text-muted-foreground">越低越稳定、越高越发散(思考模式下固定为 1)。</p>
                  <input
                    type="range"
                    min={TEMPERATURE_RANGE.min}
                    max={TEMPERATURE_RANGE.max}
                    step={TEMPERATURE_RANGE.step}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full accent-ink"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-ink">最大工具轮次</label>
                  <p className="mb-1.5 text-xs text-muted-foreground">
                    一轮对话最多调用几次工具({MAX_TURNS_RANGE.min}–{MAX_TURNS_RANGE.max})。
                  </p>
                  <input
                    type="number"
                    min={MAX_TURNS_RANGE.min}
                    max={MAX_TURNS_RANGE.max}
                    value={maxTurns}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      if (Number.isFinite(n)) setMaxTurns(n)
                    }}
                    className="w-24 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-ink outline-none transition-colors focus:border-foreground/40"
                  />
                </div>
              </div>
            )}

            {tab === "tools" && (
              <div>
                <p className="mb-3 text-xs text-muted-foreground">点卡片开关 Agent 能调用的工具。</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {AGENT_TOOL_CATALOG.map((t) => {
                    const on = tools.includes(t.name)
                    return (
                      <button
                        key={t.name}
                        onClick={() => toggleTool(t.name)}
                        className={cn(
                          "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors",
                          on ? "border-foreground/30 bg-card shadow-sm" : "border-border bg-background hover:border-foreground/20",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                            on ? "border-ink bg-ink text-paper" : "border-border",
                          )}
                        >
                          {on && <Check className="h-3 w-3" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-ink">{t.label}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{t.desc}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {tab === "knowledge" && (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground">
                  <BookText className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-medium text-ink">知识库 · 即将上线</p>
                  <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                    挂载资料(文档 / 设定集 / 参考)让 Agent 引用——知识库模块就绪后在此接入。
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button onClick={onClose} className="rounded-full border border-border px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink">
            取消
          </button>
          <button
            onClick={() => onSave({ instructions, temperature, maxTurns, tools })}
            className="rounded-full bg-ink px-3.5 py-1.5 text-sm text-paper transition-opacity hover:opacity-90"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

/// 首屏骨架
export function ChatSkeleton() {
  return (
    <div className="space-y-6" aria-hidden>
      <div className="flex gap-2.5">
        <span className="mt-0.5 h-6.5 w-6.5 shrink-0 animate-pulse rounded-full bg-muted" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-full animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      </div>
      <div className="flex justify-end">
        <div className="h-9 w-1/2 animate-pulse rounded-2xl rounded-br-md bg-muted" />
      </div>
    </div>
  )
}

/// 「在想」动效:三个点依次呼吸。比转圈更像「在思考」,也更安静 ——
/// 转圈容易被读成「卡住了」
export function ThinkingDots() {
  return (
    <span className="flex items-center gap-1" role="status" aria-label="正在思考">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60"
          animate={{ opacity: [0.25, 1, 0.25] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18, ease: "easeInOut" }}
        />
      ))}
      <span className="ml-1 text-xs text-muted-foreground">在想…</span>
    </span>
  )
}

/// 这条消息有没有「能看见的内容」。用来判断助手行是不是还空着 ——
/// 空着且还在跑,就在同一行里显示「在想」,而不是在外面另加一行(会多出一个头像)。
/// 只有推理块和有实际文字的 text 算 —— 空 text part 和工具调用状态都不算「有正文了」
function hasRenderableParts(message: UIMessage): boolean {
  return message.parts.some((p) => {
    if (p.type === "text") return !!(p as { text?: string }).text?.trim()
    if (p.type === "reasoning") return !!(p as { text?: string }).text?.trim()
    // 工具调用有自己的展示(卡片/状态行),也算有东西看
    return p.type === "data-canvas-tool" || p.type.startsWith("tool-") || p.type === "dynamic-tool"
  })
}
