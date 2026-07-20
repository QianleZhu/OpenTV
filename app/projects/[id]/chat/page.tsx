"use client"

// 规划 Agent 对话页(Claude 级体验):AI SDK useChat 流式对话。
// 能力:模型选择(规范 ID,注册表解析)/图片附件(视觉输入)/停止生成/重新生成/
// 新对话/Markdown 渲染;消息 = 文本气泡 + 工具卡片(todo/内容/工作流/运行)。
// 历史从 GET 端点载入(含工具轨迹),刷新可回放。

import { memo, use, useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import Link from "next/link"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { useChat } from "@ai-sdk/react"
import { AnimatePresence, motion } from "motion/react"
import { gsap } from "gsap"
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
  FileText,
  ListChecks,
  Loader2,
  MessagesSquare,
  Play,
  SlidersHorizontal,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  SquarePen,
  Workflow,
  Wrench,
  Wand2,
  X,
  Trash2,
} from "lucide-react"
import { chatModelReasoning, modelOptions } from "@/lib/ai/model-registry"
import {
  AGENT_TOOL_CATALOG,
  DEFAULT_AGENT_CONFIG,
  INSTRUCTIONS_MAXLEN,
  MAX_TURNS_RANGE,
  TEMPERATURE_RANGE,
  type AgentConfigData,
  type AgentToolName,
} from "@/lib/agent/config"
import { useSession } from "@/lib/auth-client"
import { cn } from "@/lib/utils"
import { UserAvatar } from "@/components/auth/user-avatar"
import { WorkflowEditor, type InitialRun } from "@/components/project/workflow-editor"
import { setRailCollapsed } from "@/components/project/use-rail-collapse"
import type { WorkflowGraph } from "@/lib/workflow/graph"
import { useConfirm } from "@/components/ui/confirm-dialog"

const CHAT_MODELS = modelOptions("chat")

type Attachment = FileUIPart & { uploading?: boolean }
type SessionItem = { id: string; title: string }

/// 贴底跟随(可复用):内容增高时若处于跟随态即贴到底;用户上滑立即脱离(无死区),
/// 滚回底部 64px 内自动续上。关闭浏览器滚动锚定以独占控制 scrollTop。主消息区与思考块都用它。
/// scrollerRef 挂到滚动容器,contentRef 挂到内容包裹层;ResizeObserver 与 scroll 监听都收在内部。
function useStickToBottom<S extends HTMLElement, C extends HTMLElement>() {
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

    // 关闭浏览器滚动锚定:内容增高时由我们独占控制 scrollTop,避免浏览器自行调整造成的打架
    scroller.style.setProperty("overflow-anchor", "none")

    // 内容增高时,只要还在跟随就贴到底(流式正文、思考、图片撑高都算)
    const ro = new ResizeObserver(() => {
      if (pinnedRef.current) scroller.scrollTop = scroller.scrollHeight
    })
    ro.observe(content)

    // 纯靠滚动方向判定,不再用「程序化标记」(自动贴底是向下动作,天生不触发上滑分支):
    //   上滑(scrollTop 变小)→ 立即脱离跟随;向下滚回底部 64px 内 → 恢复跟随并补齐到底。
    let lastTop = scroller.scrollTop
    const onScroll = () => {
      const top = scroller.scrollTop
      const goingUp = top < lastTop - 1 // -1 容忍亚像素抖动
      lastTop = top
      if (goingUp) {
        pinnedRef.current = false // 用户上滑 → 脱离跟随(无死区,任何时刻都能上滑)
        return
      }
      const distance = scroller.scrollHeight - top - scroller.clientHeight
      if (distance <= 64 && !pinnedRef.current) {
        pinnedRef.current = true
        scroller.scrollTop = scroller.scrollHeight // 回到底部附近 → 补齐并恢复跟随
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

export default function AgentChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [input, setInput] = useState("")
  const [types, setTypes] = useState<{ id: string; name: string }[]>([])
  const [selectedType, setSelectedType] = useState<string>("")
  const [systemPrompt, setSystemPrompt] = useState<string>("")
  const [systemPromptOpen, setSystemPromptOpen] = useState(false)
  // 初始渲染用确定的默认值(SSR 与首帧客户端一致,避免水合不匹配);
  // 挂载后再从 localStorage 恢复上次选择(见下方 effect)。
  const [model, setModel] = useState(CHAT_MODELS[0]?.value ?? "gpt-5.1")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // 贴底跟随:主消息滚动区 → scrollerRef(容器)/ contentRef(内容);逻辑全在 useStickToBottom 内
  const { scrollerRef, contentRef, scrollToBottom } = useStickToBottom<HTMLDivElement, HTMLDivElement>()
  
  const { confirm, dialog } = useConfirm()

  // 开发期:获取 systemPrompt 和 types
  useEffect(() => {
    let alive = true
    const url = `/api/projects/${id}/agent/system-prompt${selectedType ? `?type=${selectedType}` : ""}`
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { types?: { id: string; name: string }[]; selected?: string; systemPrompt?: string }) => {
        if (!alive) return
        if (p.types) setTypes(p.types)
        if (p.selected && !selectedType) setSelectedType(p.selected)
        if (p.systemPrompt) setSystemPrompt(p.systemPrompt)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id, selectedType])

  // 会话列表 + 当前会话:允许切换/新建
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  // 首次载入历史前先渲染骨架屏(否则会话/历史到达前是空白对话页)
  const [loading, setLoading] = useState(true)
  const refreshSessions = useCallback(async () => {
    try {
      const r = await fetch(`/api/projects/${id}/chat/sessions`)
      if (!r.ok) return
      const p = (await r.json()) as { sessions?: SessionItem[] }
      setSessions(p.sessions ?? [])
    } catch {
      /* 会话列表拉取失败不阻塞对话 */
    }
  }, [id])

  const { data: session } = useSession()
  // 后端「正在重试」的临时提示(transient data part,不入库);仅在等待阶段展示
  const [agentNotice, setAgentNotice] = useState<string | null>(null)
  const { messages, sendMessage, status, setMessages, stop, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: `/api/projects/${id}/chat` }),
    onData: (part) => {
      if (part.type === "data-agent-status") {
        const d = part.data as { kind?: string; attempt?: number; max?: number }
        if (d.kind === "retrying") setAgentNotice(`网络超时,正在重试(${d.attempt}/${d.max})…`)
      }
    },
  })

  // 实时搭画布:Agent 搭图工具产出 workflowId → 自动打开右侧内嵌画布(可手动折叠/重开)
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null)
  const [canvasOpen, setCanvasOpen] = useState(false)
  // 刚由 Agent 搭好的工作流 id:据此让本次打开演出搭建过程;重开画布/刷新恢复则不再演
  const [justBuiltId, setJustBuiltId] = useState<string | null>(null)
  const lastBuiltRef = useRef<string | null>(null)
  // 是否正处于流式生成中:用来区分「live 搭建」与「刷新加载历史里的旧图」——只有前者演出搭建
  const busyRef = useRef(false)
  useEffect(() => {
    let latest: string | null = null
    for (const m of messages) {
      if (m.role !== "assistant") continue
      for (const p of m.parts) {
        if (p.type === "tool-instantiate_workflow_preset" || p.type === "tool-build_workflow") {
          const out = (p as { output?: { ok?: boolean; workflowId?: string } }).output
          if (out?.ok && typeof out.workflowId === "string") latest = out.workflowId
        }
      }
    }
    if (latest && latest !== lastBuiltRef.current) {
      // 搭图完成是外部事件(消息流带来的),据此打开画布;lastBuiltRef 保证每张新图只开一次
      lastBuiltRef.current = latest
      setActiveWorkflowId(latest)
      setCanvasOpen(true)
      // 仅当这张图是流式过程中现搭出来的才演出;刷新时从历史里扫到的旧图直接展示,不重演
      if (busyRef.current) setJustBuiltId(latest)
    }
  }, [messages])

  // 分屏展开画布时收起左侧项目导航(减少杂乱);关闭画布或离开聊天页时恢复
  useEffect(() => {
    setRailCollapsed(canvasOpen && !!activeWorkflowId)
    return () => setRailCollapsed(false)
  }, [canvasOpen, activeWorkflowId])

  // 同步流式状态到 ref(供上面的搭图检测判断 live vs 历史,不必把 status 塞进其 deps)
  useEffect(() => {
    busyRef.current = status === "submitted" || status === "streaming"
  }, [status])

  // 分屏比例(聊天列占比,默认 50%),可拖分隔条调整,localStorage 记住;夹在 30%–70%
  const [splitRatio, setSplitRatio] = useState(0.5)
  const splitRatioRef = useRef(0.5)
  const [dragging, setDragging] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const saved = Number(localStorage.getItem("inspira:chat-split"))
    if (Number.isFinite(saved) && saved >= 0.3 && saved <= 0.7) {
      splitRatioRef.current = saved
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 一次性恢复持久化偏好,SSR 安全所需
      setSplitRatio(saved)
    }
  }, [])

  function startDividerDrag(e: React.PointerEvent) {
    e.preventDefault()
    setDragging(true)
    document.body.style.userSelect = "none"
    const move = (ev: PointerEvent) => {
      const rect = rowRef.current?.getBoundingClientRect()
      if (!rect || rect.width === 0) return
      const r = Math.min(0.7, Math.max(0.3, (ev.clientX - rect.left) / rect.width))
      splitRatioRef.current = r
      setSplitRatio(r)
    }
    const up = () => {
      setDragging(false)
      document.body.style.userSelect = ""
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      try {
        localStorage.setItem("inspira:chat-split", String(splitRatioRef.current))
      } catch {
        /* localStorage 不可用则忽略 */
      }
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // 载入/切换会话:先隐藏容器(消息渲染进隐藏容器 → 无闪),双 rAF 后整体淡入+轻微上滑就位并滚到底
  const presentConversation = useCallback(
    (msgs: UIMessage[]) => {
      if (contentRef.current) gsap.set(contentRef.current, { autoAlpha: 0 })
      setMessages(msgs)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (contentRef.current) {
            gsap.to(contentRef.current, {
              autoAlpha: 1,
              y: 0,
              duration: 0.4,
              ease: "power2.out",
              startAt: { y: 6 },
              clearProps: "opacity,visibility,transform",
            })
          }
          scrollToBottom()
        }),
      )
    },
    [contentRef, setMessages, scrollToBottom],
  )

  // 深度思考开关:仅对支持思考的模型有意义,默认开(能力判断在 ModelMenu 内)
  const [thinking, setThinking] = useState(true)
  // Agent 配置(每项目):温度/最大轮次/自定义指令/可用工具,以及模型/思考的持久化来源
  const [agentConfig, setAgentConfig] = useState<AgentConfigData>(DEFAULT_AGENT_CONFIG)
  const [configOpen, setConfigOpen] = useState(false)

  // 保存配置补丁到 DB(乐观更新 + 服务端规整回填)
  const saveConfig = useCallback(
    async (patch: Partial<AgentConfigData>) => {
      setAgentConfig((c) => ({ ...c, ...patch }))
      try {
        const r = await fetch(`/api/projects/${id}/agent-config`, {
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
    [id],
  )

  // 挂载载入 Agent 配置:初始化模型/思考(取代 localStorage,改为 DB 持久化),并填充配置弹窗字段。
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${id}/agent-config`)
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
  }, [id])

  const pickModel = (value: string) => {
    setModel(value)
    void saveConfig({ model: value })
  }
  const pickThinking = (value: boolean) => {
    setThinking(value)
    void saveConfig({ thinking: value })
  }

  // 载入默认会话历史(含工具轨迹 parts)+ 会话列表,仅首挂载一次
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${id}/chat`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { sessionId: string; messages: UIMessage[] }) => {
        if (!alive) return
        setActiveSessionId(p.sessionId)
        if (p.messages.length > 0) presentConversation(p.messages) // 进入页面即淡入并定位到最新对话底部
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false) // 历史到达(或失败)后撤下骨架屏
      })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 异步拉取,setState 在 promise 回调里,SSR 安全
    void refreshSessions()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // 一轮对话结束后刷新会话列表(标题可能被自动命名、顺序按活跃变化)
  const prevStatusRef = useRef(status)
  useEffect(() => {
    if (prevStatusRef.current !== "ready" && status === "ready") void refreshSessions()
    prevStatusRef.current = status
  }, [status, refreshSessions])

  const busy = status === "submitted" || status === "streaming"
  const uploading = attachments.some((a) => a.uploading)

  // 重试提示是过渡态:只在这轮进行中、且尚无真内容(或最终错误文本)时展示——用派生条件而非清 state
  const lastMsg = messages[messages.length - 1]
  const lastAssistantHasText =
    lastMsg?.role === "assistant" &&
    lastMsg.parts.some((p) => p.type === "text" && p.text.trim().length > 0)
  const showAgentNotice = !!agentNotice && busy && !lastAssistantHasText

  // 分屏(画布展开)时聊天列变窄,而 sm:/lg: 是按视口非按列宽 → 头部走紧凑模式(按钮只留图标、隐副标题)
  const compact = canvasOpen && !!activeWorkflowId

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
    setAgentNotice(null) // 新一轮:清掉上轮的重试提示
    scrollToBottom() // 主动发消息时重新贴底,即使此前上滑过也把视图拉回最新
    void sendMessage({ text: text || "(见附件)", files }, { body: { model, thinking, sessionId: activeSessionId, type: selectedType } })
    // 新用户气泡从右侧轻微滑入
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
      const r = await fetch(`/api/projects/${id}/chat/sessions`, { method: "POST" })
      const p = (await r.json()) as { sessionId?: string }
      if (p.sessionId) {
        setActiveSessionId(p.sessionId)
        setSessions((prev) => [{ id: p.sessionId as string, title: "默认会话" }, ...prev])
      }
    } catch {
      /* 建会话失败:仍清空,可在默认会话开新话题 */
    }
    setMessages([])
  }

  // 切换到某个历史会话:载入其消息(流式进行中不切,避免打断)
  async function switchSession(sid: string) {
    if (busy || sid === activeSessionId) return
    setActiveSessionId(sid)
    try {
      const r = await fetch(`/api/projects/${id}/chat?sessionId=${encodeURIComponent(sid)}`)
      if (!r.ok) return
      const p = (await r.json()) as { messages?: UIMessage[] }
      presentConversation(p.messages ?? []) // 切换后淡入并定位到底部(旧内容淡出→新内容淡入)
    } catch {
      /* 切换失败:保持原样,用户可重试 */
    }
  }

  async function deleteSession(sid: string) {
    if (busy) return
    const ok = await confirm({
      title: "确定删除此会话？",
      danger: true,
    })
    if (!ok) return
    
    try {
      const r = await fetch(`/api/projects/${id}/chat/sessions/${encodeURIComponent(sid)}`, { method: "DELETE" })
      if (!r.ok) return
      
      const refreshReq = await fetch(`/api/projects/${id}/chat/sessions`)
      const refreshRes = (await refreshReq.json()) as { sessions?: SessionItem[] }
      const newSessions = refreshRes.sessions ?? []
      setSessions(newSessions)
      
      if (sid === activeSessionId) {
        if (newSessions.length > 0) {
          void switchSession(newSessions[0].id)
        } else {
          const r2 = await fetch(`/api/projects/${id}/chat`)
          if (r2.ok) {
            const p = (await r2.json()) as { sessionId: string; messages: UIMessage[] }
            setActiveSessionId(p.sessionId)
            presentConversation(p.messages)
            void refreshSessions()
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  return (
    // 与内容/工作流页同款高度模式:min-h-0 flex-1 填充被布局约束的高度,flex-col 分区;
    // overflow-hidden 兜底,只有中间消息区(min-h-0 flex-1 overflow-y-auto)内部滚动,
    // header 与输入框 shrink-0 固定,不随页面滑动。
    <div
      ref={rowRef}
      className="flex min-h-0 flex-1 overflow-hidden"
      style={{ "--chat-w": `${Math.round(splitRatio * 100)}%` } as CSSProperties}
    >
      {/* 左:聊天列。有活动画布时在 lg 按 --chat-w 分屏(可拖分隔条调);窄屏保持全宽,画布走覆盖层 */}
      <div
        className={cn(
          "flex min-h-0 w-full flex-col overflow-hidden",
          !dragging && "transition-[width] duration-300",
          canvasOpen && activeWorkflowId ? "lg:w-[var(--chat-w)] lg:min-w-[360px]" : "lg:w-full",
        )}
      >
      {/* header:标题 + 会话切换 + 新对话。固定高度 h-14 与右侧画布头对齐(分屏时底边线一条直线) */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4 sm:px-6">
          <div className="min-w-0">
            <h1 className="truncate font-heading text-lg font-semibold tracking-tight text-ink">规划 Agent</h1>
            <p className={cn("truncate text-xs text-muted-foreground", compact ? "hidden" : "hidden sm:block")}>
              说出想法,Agent 会写好剧本、搭好工作流;内容确认后再进生产
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {activeWorkflowId && (
              <button
                onClick={() => setCanvasOpen((o) => !o)}
                title={canvasOpen ? "隐藏画布" : "查看画布"}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  canvasOpen
                    ? "border-vermilion/40 text-vermilion"
                    : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink",
                )}
              >
                <Workflow className="h-4 w-4" />
                <span className={compact ? "hidden" : "hidden sm:inline"}>画布</span>
              </button>
            )}
            <button
              onClick={() => setConfigOpen(true)}
              title="Agent 配置"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className={compact ? "hidden" : "hidden sm:inline"}>配置</span>
            </button>
            <SessionMenu
              sessions={sessions}
              activeId={activeSessionId}
              disabled={busy}
              compact={compact}
              onSwitch={(sid) => void switchSession(sid)}
              onDelete={deleteSession}
            />
            <button
              onClick={newConversation}
              disabled={busy}
              title="新对话"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:opacity-40"
            >
              <SquarePen className="h-4 w-4" />
              <span className={compact ? "hidden" : "hidden sm:inline"}>新对话</span>
            </button>
          </div>
        </div>

        {/* messages(唯一滚动区;min-h-0 让 flex 子项能收缩并内部滚动) */}
        <div ref={scrollerRef} className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div ref={contentRef} className="mx-auto max-w-2xl space-y-6">
            {loading ? (
              <ChatSkeleton />
            ) : (
              <>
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
                    onRegenerate={() => void regenerate({ body: { model, thinking, sessionId: activeSessionId, type: selectedType } })}
                  />
                ))}
                {status === "submitted" && !showAgentNotice && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Agent 正在思考…
                  </div>
                )}
                {showAgentNotice && (
                  <div className="flex items-center gap-2 text-sm text-destructive">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {agentNotice}
                  </div>
                )}
                {status === "error" && (
                  <p className="text-sm text-destructive">这轮对话出错了,请重试。</p>
                )}
              </>
            )}
          </div>
        </div>

        {/* composer(Claude 式):附件与文本在上,左下加号、右下模型选择+发送。shrink-0 固定不压缩 */}
        <div className="shrink-0 border-t border-border px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-2xl">
            {systemPromptOpen && (
              <div className="mb-3 flex flex-col rounded-xl border border-border bg-card shadow-sm">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                  <span className="text-xs font-semibold text-muted-foreground">系统提示词(开发)</span>
                  <button
                    onClick={() => setSystemPromptOpen(false)}
                    className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-[50vh] overflow-auto p-3">
                  <pre className="whitespace-pre-wrap font-mono text-xs text-ink">{systemPrompt}</pre>
                </div>
              </div>
            )}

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
                  {types.length > 0 && (
                    <select
                      value={selectedType}
                      onChange={(e) => setSelectedType(e.target.value)}
                      title="Agent 类型(开发)"
                      className="h-8 max-w-28 cursor-pointer truncate rounded-lg border border-border bg-background px-2 text-xs text-muted-foreground outline-none transition-colors hover:border-foreground/20 hover:text-ink focus:border-foreground/40"
                    >
                      {types.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    onClick={() => setSystemPromptOpen(!systemPromptOpen)}
                    title="查看系统提示词(开发)"
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent transition-colors hover:bg-accent hover:text-ink",
                      systemPromptOpen ? "bg-accent text-ink" : "text-muted-foreground"
                    )}
                  >
                    <FileText className="h-4 w-4" />
                  </button>

                  {/* 模型 + 深度思考开关都收进这个菜单(Claude 式) */}
                  <ModelMenu
                    value={model}
                    onChange={pickModel}
                    thinking={thinking}
                    onThinkingChange={pickThinking}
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

      {/* 可拖动分隔条(仅 lg 并排时);拖动改分屏比例 */}
      {canvasOpen && activeWorkflowId && (
        <div
          onPointerDown={startDividerDrag}
          title="拖动调整分屏比例"
          className={cn(
            "hidden w-1.5 shrink-0 cursor-col-resize border-l border-border transition-colors lg:block",
            dragging ? "bg-vermilion/50" : "bg-border hover:bg-vermilion/40",
          )}
        />
      )}

      {/* 右:内嵌画布(桌面并排;窄屏全屏覆盖)。Agent 搭图后自动开,可折叠 */}
      {canvasOpen && activeWorkflowId && (
        <div className="fixed inset-0 z-40 flex min-h-0 bg-background lg:static lg:z-auto lg:flex-1 lg:bg-transparent">
          <AgentCanvasPanel
            key={activeWorkflowId}
            projectId={id}
            workflowId={activeWorkflowId}
            animateBuild={justBuiltId === activeWorkflowId}
            onClose={() => setCanvasOpen(false)}
            onAnimated={() => setJustBuiltId(null)}
            onSwitch={(wid) => setActiveWorkflowId(wid)}
          />
        </div>
      )}

      {configOpen && (
        <AgentConfigModal
          projectId={id}
          config={agentConfig}
          onClose={() => setConfigOpen(false)}
          onSave={(patch) => {
            void saveConfig(patch)
            setConfigOpen(false)
          }}
        />
      )}
      {dialog}
    </div>
  )
}

/* ---------------- 模型选择(Claude 式):输入框内无边框文字触发,向上弹出;
   深度思考开关收进菜单底部(仅支持思考的模型显示),简洁 + 悬浮说明 ---------------- */

type CanvasPanelData = {
  workflowId: string
  workflows: { id: string; name: string }[]
  graph: WorkflowGraph
  initialRun: InitialRun | null
}

/// 聊天右侧内嵌画布:拉取选中工作流数据,渲染瘦身版 WorkflowEditor(可编辑、自动保存、可跑)
function AgentCanvasPanel({
  projectId,
  workflowId,
  animateBuild = false,
  onClose,
  onAnimated,
  onSwitch,
}: {
  projectId: string
  workflowId: string
  /// 是否演出搭建过程(仅 Agent 刚搭好那次;重开画布不重放)
  animateBuild?: boolean
  onClose: () => void
  /// 挂载后回调父级清掉「刚搭好」标记,避免下次重开又演一遍
  onAnimated?: () => void
  /// 切换到另一张画布(Agent 建了多张时):改父级 activeWorkflowId → 本面板重挂重取
  onSwitch?: (workflowId: string) => void
}) {
  const [data, setData] = useState<CanvasPanelData | null>(null)
  const [failed, setFailed] = useState(false)
  // 捕获挂载时的「刚搭好」:父级随后清标记不影响本次(WorkflowEditor 在数据到达后才挂载)
  const [animate] = useState(animateBuild)
  useEffect(() => {
    if (animate) onAnimated?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅挂载消费一次
  }, [])

  // 父级按 activeWorkflowId keyed,workflowId 变即整体重挂 → 无需手动重置 data/failed
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${projectId}/workflow?w=${encodeURIComponent(workflowId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: CanvasPanelData) => {
        if (!alive) return
        // workflowId 为 null = 该工作流已删/不存在 → 显示占位,不挂空画布
        if (p.workflowId) setData(p)
        else setFailed(true)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [projectId, workflowId])

  const name = data?.workflows.find((w) => w.id === data.workflowId)?.name ?? "画布"

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 固定高度 h-14 与左侧聊天头对齐(分屏时两侧底边线连成一条) */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        {data && data.workflows.length > 1 ? (
          <CanvasWorkflowMenu
            workflows={data.workflows}
            activeId={data.workflowId}
            onSwitch={(wid) => onSwitch?.(wid)}
          />
        ) : (
          <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink">
            <Workflow className="h-4 w-4 shrink-0 text-vermilion" />
            <span className="truncate">{name}</span>
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href={`/projects/${projectId}/workflow?w=${workflowId}`}
            target="_blank"
            rel="noreferrer"
            title="打开完整编辑器"
            className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">完整编辑器</span>
          </a>
          <button
            onClick={onClose}
            title="收起画布"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {data ? (
          <WorkflowEditor
            embedded
            animateBuild={animate}
            key={data.workflowId}
            projectId={projectId}
            workflowId={data.workflowId}
            workflows={data.workflows}
            initialGraph={data.graph}
            initialRun={data.initialRun}
          />
        ) : failed ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            画布加载失败,请重试
          </div>
        ) : (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            载入画布…
          </div>
        )}
      </div>
    </div>
  )
}

type ConfigTab = "general" | "tools" | "knowledge" | "skills"

/// Agent 配置弹窗:宽版横向布局 + 左侧 tab 栏(常规 / 工具 / 知识库),v0 黑白卡片风。
/// 本地草稿编辑,保存时回传补丁。
function AgentConfigModal({
  projectId,
  config,
  onClose,
  onSave,
}: {
  projectId: string
  config: AgentConfigData
  onClose: () => void
  onSave: (patch: Partial<AgentConfigData>) => void
}) {
  const [tab, setTab] = useState<ConfigTab>("general")
  const [instructions, setInstructions] = useState(config.instructions)
  const [temperature, setTemperature] = useState(config.temperature)
  const [maxTurns, setMaxTurns] = useState(config.maxTurns)
  const [tools, setTools] = useState<AgentToolName[]>(config.tools)
  const [enabledSkillIds, setEnabledSkillIds] = useState<string[]>(config.enabledSkillIds || [])
  const [skillsList, setSkillsList] = useState<{ id: string; name: string; description?: string; whenToUse?: string }[]>([])
  const [loadingSkills, setLoadingSkills] = useState(false)

  useEffect(() => {
    if (tab === "skills" && skillsList.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching data safely
      setLoadingSkills(true)
      fetch(`/api/projects/${projectId}/skills`)
        .then((r) => r.json())
        .then((data) => setSkillsList(data.skills || []))
        .catch(console.error)
        .finally(() => setLoadingSkills(false))
    }
  }, [tab, projectId, skillsList.length])

  const toggleTool = (name: AgentToolName) =>
    setTools((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]))

  const tabs: { id: ConfigTab; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: "general", label: "常规", icon: SlidersHorizontal },
    { id: "tools", label: "工具", icon: Wrench },
    { id: "knowledge", label: "知识库", icon: BookText },
    { id: "skills", label: "技巧库", icon: Wand2 },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden />
      <div className="relative z-10 flex h-[30rem] max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
        {/* header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="font-heading text-base font-semibold tracking-tight text-ink">Agent 配置</h2>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* body:左侧 tab 栏 + 右侧内容 */}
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
                          on
                            ? "border-foreground/30 bg-card shadow-sm"
                            : "border-border bg-background hover:border-foreground/20",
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

            {tab === "skills" && (
              <div>
                <p className="mb-3 text-xs text-muted-foreground">勾选启用的技巧,Agent 会看到其描述、需要时读取全文。</p>
                {loadingSkills ? (
                  <div className="flex h-32 items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : skillsList.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border py-8 text-center">
                    <p className="text-sm text-muted-foreground">暂无技巧,可前往左侧「技巧库」添加。</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {skillsList.map((skill) => {
                      const on = enabledSkillIds.includes(skill.id)
                      return (
                        <button
                          key={skill.id}
                          onClick={() => setEnabledSkillIds((prev) => on ? prev.filter(id => id !== skill.id) : [...prev, skill.id])}
                          className={cn(
                            "flex w-full items-center justify-between rounded-xl border p-3 text-left transition-colors",
                            on
                              ? "border-foreground/30 bg-card shadow-sm"
                              : "border-border bg-background hover:border-foreground/20",
                          )}
                        >
                          <div className="min-w-0 pr-4">
                            <span className="block text-sm font-medium text-ink truncate">{skill.name}</span>
                            {(skill.whenToUse || skill.description) && (
                              <span className="mt-0.5 block text-xs text-muted-foreground truncate">
                                {skill.whenToUse ? `何时用: ${skill.whenToUse}` : skill.description}
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              "flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors",
                              on ? "justify-end bg-ink" : "justify-start bg-border"
                            )}
                          >
                            <span className="h-4 w-4 rounded-full bg-paper shadow-sm" />
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-full border border-border px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
          >
            取消
          </button>
          <button
            onClick={() => onSave({ instructions, temperature, maxTurns, tools, enabledSkillIds })}
            className="rounded-full bg-ink px-3.5 py-1.5 text-sm text-paper transition-opacity hover:opacity-90"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

/// 首屏骨架:历史/会话到达前占位,避免空白对话页(用 bg-muted + animate-pulse)
function ChatSkeleton() {
  return (
    <div className="space-y-6" aria-hidden>
      <div className="flex gap-3">
        <span className="mt-0.5 h-7 w-7 shrink-0 animate-pulse rounded-full bg-muted" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-full animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      </div>
      <div className="flex justify-end">
        <div className="h-9 w-1/2 animate-pulse rounded-2xl rounded-br-md bg-muted" />
      </div>
      <div className="flex gap-3">
        <span className="mt-0.5 h-7 w-7 shrink-0 animate-pulse rounded-full bg-muted" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-5/6 animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-full animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      </div>
    </div>
  )
}

/// 会话切换下拉:显示当前会话标题,点开列出全部会话,点选切换;流式进行中禁用
function SessionMenu({
  sessions,
  activeId,
  disabled,
  compact = false,
  onSwitch,
  onDelete,
}: {
  sessions: SessionItem[]
  activeId: string | null
  disabled: boolean
  compact?: boolean
  onSwitch: (id: string) => void
  onDelete: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = sessions.find((s) => s.id === activeId)

  // 打开时:从顶部轻微展开淡入(收起走即时卸载,不做退出动画)
  useEffect(() => {
    if (open && menuRef.current) {
      gsap.fromTo(
        menuRef.current,
        { autoAlpha: 0, y: -6 },
        { autoAlpha: 1, y: 0, duration: 0.16, ease: "power2.out", transformOrigin: "top right" },
      )
    }
  }, [open])

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        title="切换会话"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:opacity-40"
      >
        <MessagesSquare className="h-4 w-4" />
        <span className={cn("max-w-[9rem] truncate", compact ? "hidden" : "hidden sm:inline")}>
          {current?.title ?? "会话"}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
          {/* 透明背板:点击外部收起 */}
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            ref={menuRef}
            className="absolute right-0 z-40 mt-1.5 max-h-80 w-64 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-md"
          >
            {sessions.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">暂无历史会话</p>
            ) : (
              sessions.map((s) => {
                const active = s.id === activeId
                return (
                  <div key={s.id} className="group relative flex items-center">
                    <button
                      onClick={() => {
                        setOpen(false)
                        onSwitch(s.id)
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg py-2 pl-3 pr-8 text-left text-sm transition-colors ${
                        active ? "bg-accent text-ink" : "text-foreground hover:bg-accent/60"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{s.title}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setOpen(false)
                        onDelete(s.id)
                      }}
                      title="删除会话"
                      className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-destructive group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </>
      )}
    </div>
  )
}

/// 右侧画布头的「切换画布」下拉:Agent 建了多张工作流时,在此选看哪一张(镜像 SessionMenu,仅切换)
function CanvasWorkflowMenu({
  workflows,
  activeId,
  onSwitch,
}: {
  workflows: { id: string; name: string }[]
  activeId: string
  onSwitch: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = workflows.find((w) => w.id === activeId)

  useEffect(() => {
    if (open && menuRef.current) {
      gsap.fromTo(
        menuRef.current,
        { autoAlpha: 0, y: -6 },
        { autoAlpha: 1, y: 0, duration: 0.16, ease: "power2.out", transformOrigin: "top left" },
      )
    }
  }, [open])

  return (
    <div className="relative min-w-0">
      <button
        onClick={() => setOpen((o) => !o)}
        title="切换画布"
        className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-ink transition-colors hover:bg-accent"
      >
        <Workflow className="h-4 w-4 shrink-0 text-vermilion" />
        <span className="truncate">{current?.name ?? "画布"}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
          {/* 透明背板:点击外部收起 */}
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            ref={menuRef}
            className="absolute left-0 z-40 mt-1.5 max-h-80 w-64 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-md"
          >
            {workflows.map((w) => {
              const active = w.id === activeId
              return (
                <button
                  key={w.id}
                  onClick={() => {
                    setOpen(false)
                    if (!active) onSwitch(w.id)
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    active ? "bg-accent text-ink" : "text-foreground hover:bg-accent/60"
                  }`}
                >
                  <Workflow className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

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
      <div data-msg="user" className="flex justify-end gap-3">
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
            const reasoning = part as {
              text?: string
              state?: string
              providerMetadata?: { anthropic?: { signature?: string } }
            }
            // 有思考正文(DeepSeek V4 Pro / Gemini 3.1 Pro):正常折叠展示
            if (reasoning.text?.trim()) {
              return <ReasoningBlock key={i} text={reasoning.text} streaming={reasoning.state === "streaming"} />
            }
            // 无正文但带签名:Claude 经 Evolink 只回思考签名(signature)、不回思考文本——
            // 模型确实深度思考了(签名可证),是供应商剥离了正文,不是没思考。诚实提示,别静默留空。
            const hasSignature = typeof reasoning.providerMetadata?.anthropic?.signature === "string"
            // 流式刚起步、正文可能马上到(DeepSeek/Gemini):先不显示,避免闪一下
            if (reasoning.state === "streaming" && !hasSignature) return null
            return <ReasoningWithheld key={i} />
          }
          if (part.type === "text") {
            if (!part.text.trim()) return null
            // 该文本片段是否仍在流式:优先信任 part.state(逐片段准确),缺失则退回「最后一条 + 忙」
            const st = (part as { state?: string }).state
            const streamingText = st ? st === "streaming" : isLastAssistant && busy
            return <Markdown key={i} text={part.text} streaming={streamingText} />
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

/// 折叠态的一句摘要:取思考正文首行、截断到约 40 字;取不到退回固定文案
function reasoningSummary(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return "思考过程"
  const firstLine = trimmed.split("\n")[0].trim()
  if (!firstLine) return "思考过程"
  if (firstLine.length > 40) return firstLine.slice(0, 40) + "…"
  return trimmed.length > firstLine.length ? firstLine + "…" : firstLine
}

/// 思考过程(Claude 式):去掉笨重卡片,时间线观感——流式时自动展开+呼吸提示,
/// 结束后折叠成一行摘要,点击展开看全文(左侧细竖线 + 缩进次级灰,弹性高度动画)。
function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  // 无手动干预时,展开状态跟随 streaming:思考中展开、结束后折叠
  const [toggled, setToggled] = useState<boolean | null>(null)
  const isOpen = toggled ?? streaming
  // 思考流式时其内部滚动容器也贴底跟随(用户上滑可脱离,滚回底部续上)
  const { scrollerRef, contentRef } = useStickToBottom<HTMLDivElement, HTMLDivElement>()

  return (
    <div className="my-3 max-w-[92%]">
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
            {/* 左侧细竖线 ml-[7px] 对齐上方 16px 图标中心;缩进 + 次级灰,营造时间线感;内部贴底跟随 */}
            <div
              ref={scrollerRef}
              className="ml-[7px] mt-1.5 max-h-[60vh] overflow-y-auto whitespace-pre-wrap border-l-2 border-border py-1 pl-4 text-[13px] leading-relaxed text-muted-foreground"
            >
              <div ref={contentRef}>{text}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/// 思考已发生但供应商未透传正文(如 Claude 经 Evolink 只回签名):一行安静的诚实提示,悬浮看详情
function ReasoningWithheld() {
  return (
    <div
      title="模型已启用深度思考(思考签名可证),但当前供应商未返回思考正文。想查看完整思考过程,可切换到 DeepSeek V4 Pro 或 Gemini 3.1 Pro。"
      className="my-3 flex w-fit cursor-help items-center gap-2 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-ink"
    >
      <Brain className="h-4 w-4 shrink-0 opacity-80" />
      <span>已深度思考 · 该模型不返回思考正文</span>
    </div>
  )
}

// 正文 Markdown 排版 className(流式两层与非流式共用)
const MARKDOWN_PROSE =
  "max-w-[92%] text-sm leading-relaxed text-ink [&_a]:text-vermilion [&_a]:underline [&_code]:rounded [&_code]:bg-accent [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px] [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:mb-1.5 [&_h3]:mt-2 [&_h3]:font-medium [&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border [&_pre]:bg-background [&_pre]:p-3 [&_strong]:font-semibold [&_table]:my-2 [&_table]:w-full [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:bg-accent/60 [&_th]:px-2 [&_th]:py-1 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5"

const REMARK = [remarkGfm]
const STREAM_REVEAL_MS = 600

/// 已定格内容:干净 Markdown。记忆化——内容前缀不变则不重解析(流式每 token 重渲时避免重复 parse)。
const SettledMarkdown = memo(function SettledMarkdown({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={REMARK}>{content}</ReactMarkdown>
})

/// assistant 正文:真实 SSE 仍逐字进入,但可见 Markdown 每 300ms 批量刷新一次。
/// 这样隐藏部分不显示,显示出来的始终是 ReactMarkdown,不会出现 span → Markdown 的闪烁替换。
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
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.34,
          ease: "power3.out",
          overwrite: "auto",
          stagger: 0.035,
          clearProps: "opacity,visibility,transform",
        },
      )
    } else {
      const lastBlock = blocks.at(-1)
      if (lastBlock) {
        gsap.killTweensOf(lastBlock)
        gsap.fromTo(
          lastBlock,
          { autoAlpha: 0.92 },
          {
            autoAlpha: 1,
            duration: 0.18,
            ease: "power1.out",
            overwrite: "auto",
            clearProps: "opacity,visibility",
          },
        )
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
  create_content: "写入内容库", // 历史会话的旧工具名(已并入 upsert_content)
  update_content: "更新内容",
  instantiate_workflow_preset: "实例化工作流预设",
  build_workflow: "搭建工作流",
  run_workflow: "触发运行",
  read_run_results: "读取运行结果",
}

/// 工具调用 → 卡片:计划清单/内容对象/工作流/运行;失败红字(Agent 通常自愈重试);进行中转圈
/// 工具卡外壳:出现时轻微入场(display:contents 不占布局,动画作用在真正的卡片上)
function ToolCard(props: { part: ToolPart; projectId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.firstElementChild
    if (el) {
      gsap.from(el, { autoAlpha: 0, y: 6, duration: 0.3, ease: "power2.out", clearProps: "opacity,visibility,transform" })
    }
  }, [])
  return (
    <div ref={ref} className="contents">
      <ToolCardBody {...props} />
    </div>
  )
}

function ToolCardBody({ part, projectId }: { part: ToolPart; projectId: string }) {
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
    if (name === "upsert_content" || name === "create_content" || name === "update_content") {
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
