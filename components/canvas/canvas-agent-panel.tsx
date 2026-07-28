"use client"

// 画布右侧 Agent copilot 侧栏:接真实 Agent 模块(AI SDK useChat 流式对话)。
// 能力:流式对话 / 图片附件 / 停止 / 重新生成 / 新对话 / 模型与思考选择 / 配置(工具·skills) /
//   「/」引用技巧库(选中生成 chip,发送时把该技巧全文随本轮交给 Agent)。
// 后端与旧 chat 页共用同一套 API(/api/projects/[id]/chat··· + agent-config;技巧库为工作区级 /api/skills)。

import { useCallback, useEffect, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai"
import type { FileUIPart, UIMessage } from "ai"
import { useReactFlow } from "@xyflow/react"
import { gsap } from "gsap"
import {
  ArrowUp,
  Image as ImageIcon,
  Loader2,
  PanelRightClose,
  Plus,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Video,
  X,
  FileText,
  Clapperboard,
  UserRound,
  Wand2,
} from "lucide-react"
import { patchAssetData, patchShotPrompt } from "./nodes/storyboard-store"
import { DEFAULT_AGENT_CONFIG, type AgentConfigData } from "@/lib/agent/config"
import { useSession } from "@/lib/auth-client"
import { cn } from "@/lib/utils"
import { skillCategoryLabel, skillCategoryOrder } from "@/lib/skills/categories"
import {
  CHAT_MODELS,
  useStickToBottom,
  MessageRow,
  ModelMenu,
  AgentConfigModal,
  ChatSkeleton,
} from "./agent-chat-ui"

type Attachment = FileUIPart & { uploading?: boolean }
type SkillRef = { id: string; name: string; category?: string }

const SUGGESTIONS = [
  { icon: FileText, label: "帮我写一版剧本" },
  { icon: Clapperboard, label: "拆成分镜脚本" },
  { icon: UserRound, label: "设计一个角色" },
]

export function CanvasAgentPanel({
  projectId,
  selectedNodeId,
  onClose,
}: {
  projectId: string
  /// 画布上唯一选中的节点(节点引用:Agent 感知/可更新它)
  selectedNodeId?: string | null
  onClose: () => void
}) {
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
  // 「/」引用技巧:选中的技巧(chip)、工作区技巧候选、以及 / 选择器状态
  const [referencedSkills, setReferencedSkills] = useState<SkillRef[]>([])
  const [allSkills, setAllSkills] = useState<SkillRef[]>([])
  const [skillMenu, setSkillMenu] = useState<{ open: boolean; query: string; index: number }>({
    open: false,
    query: "",
    index: 0,
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const { scrollerRef, contentRef, scrollToBottom } = useStickToBottom<HTMLDivElement, HTMLDivElement>()

  const { data: session } = useSession()
  const userName = session?.user?.name ?? "你"
  const userImage = session?.user?.image

  // ── 节点引用:画布选中节点 → chip;发送带节点快照;Agent 可 update_node 写回 ──
  const rf = useReactFlow()
  const [nodeRef, setNodeRef] = useState<string | null>(null)
  const [prevSel, setPrevSel] = useState<string | null>(null)
  if ((selectedNodeId ?? null) !== prevSel) {
    // 渲染期同步(React 官方模式):有新选中就跟随;取消选中保留 chip(✕ 手动移除)
    setPrevSel(selectedNodeId ?? null)
    if (selectedNodeId) setNodeRef(selectedNodeId)
  }
  const refNode = nodeRef ? rf.getNode(nodeRef) : undefined
  const refNodeData = (refNode?.data ?? {}) as {
    title?: string
    url?: string
    filename?: string
    prompt?: string
    content?: string
    scriptNodeId?: string
    assetId?: string
    shotId?: string
    model?: string
    aspectRatio?: string
    resolution?: string
    quality?: string
    duration?: number
  }
  const NODE_TYPE_LABEL: Record<string, string> = {
    text: "文本",
    script: "脚本生成器",
    image: "图片",
    video: "视频",
    audio: "音频",
    shotGroup: "分镜组",
    assetGroup: "资产组",
  }
  const refNodeLabel =
    refNodeData.title || refNodeData.filename || NODE_TYPE_LABEL[refNode?.type ?? ""] || "节点"

  /// 序列化节点快照(提示词 / 输入 / 输出 / 参数;绑定分镜/资产则读 Storyboard 记录)
  async function buildNodeContext(): Promise<string | undefined> {
    if (!nodeRef) return undefined
    const node = rf.getNode(nodeRef)
    if (!node) return undefined
    const d = node.data as typeof refNodeData
    const typeLabel = NODE_TYPE_LABEL[node.type ?? ""] ?? node.type
    const lines: string[] = [`节点:${d.title || typeLabel}(nodeId: ${node.id},类型: ${typeLabel})`]

    let prompt = d.prompt ?? ""
    let output = d.url ?? ""
    if (d.scriptNodeId && (d.assetId || d.shotId)) {
      try {
        const rec = (await fetch(`/api/projects/${projectId}/storyboard?nodeId=${d.scriptNodeId}`, {
          cache: "no-store",
        }).then((r) => (r.ok ? r.json() : null))) as {
          assets?: { id: string; name: string; kind: string; imagePrompt?: string; imageUrl?: string }[]
          shots?: { id: string; duration?: number; scene?: string; imagePrompt?: string; videoPrompt?: string; frameUrl?: string; videoUrl?: string }[]
        } | null
        if (rec && d.assetId) {
          const a = rec.assets?.find((x) => x.id === d.assetId)
          if (a) {
            lines.push(`绑定:资产设定图「${a.name}」(${a.kind})`)
            prompt = a.imagePrompt ?? ""
            output = a.imageUrl ?? ""
          }
        } else if (rec && d.shotId) {
          const s = rec.shots?.find((x) => x.id === d.shotId)
          if (s) {
            lines.push(
              `绑定:分镜 #${s.id}(${node.type === "image" ? "分镜图" : "分镜视频"};时长 ${s.duration ?? "?"}s;画面:${(s.scene ?? "").slice(0, 120)})`,
            )
            prompt = (node.type === "image" ? s.imagePrompt : s.videoPrompt) ?? ""
            output = (node.type === "image" ? s.frameUrl : s.videoUrl) ?? ""
          }
        }
      } catch {
        /* 记录读取失败:退回节点自身数据 */
      }
    }

    if (node.type === "text") {
      const content = String(d.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      if (content) lines.push(`文本内容:\n${content.slice(0, 1500)}`)
    }
    if (prompt) lines.push(`当前提示词:\n${prompt}`)

    const params: string[] = []
    if (d.model) params.push(`模型 ${d.model}`)
    if (d.aspectRatio) params.push(`画幅 ${d.aspectRatio}`)
    if (d.resolution) params.push(`画质 ${d.resolution}`)
    if (d.quality) params.push(`分辨率 ${d.quality}`)
    if (d.duration) params.push(`时长 ${d.duration}s`)
    if (params.length > 0) lines.push(`参数:${params.join(" · ")}`)

    const inputs = rf
      .getEdges()
      .filter((e) => e.target === node.id)
      .map((e) => rf.getNode(e.source))
      .filter((n): n is NonNullable<typeof n> => !!n)
      .map((n) => {
        const dd = n.data as typeof refNodeData
        if (n.type === "text") {
          const t = String(dd.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
          return `- 文本:「${t.slice(0, 120)}${t.length > 120 ? "…" : ""}」`
        }
        return `- ${NODE_TYPE_LABEL[n.type ?? ""] ?? n.type}:${dd.title || dd.filename || "未命名"}${dd.url ? "(有内容)" : ""}`
      })
    if (inputs.length > 0) lines.push(`接收的输入(连线进来):\n${inputs.join("\n")}`)
    lines.push(output ? `已有输出:${output}` : "尚未生成输出")
    return lines.join("\n")
  }

  const { messages, sendMessage, status, setMessages, stop, regenerate, addToolOutput } = useChat({
    transport: new DefaultChatTransport({ api: `/api/projects/${projectId}/chat` }),
    // 客户端工具结果回传后自动继续本轮(Agent 工具循环)
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onData: (part) => {
      if (part.type === "data-agent-status") {
        const d = part.data as { kind?: string; attempt?: number; max?: number }
        if (d.kind === "retrying") setAgentNotice(`网络超时,正在重试(${d.attempt}/${d.max})…`)
      }
    },
    // update_node 是客户端工具:画布侧执行(实时生效、随画布自动保存;绑定实体落 Storyboard)
    onToolCall: ({ toolCall }) => {
      if (toolCall.toolName !== "update_node") return
      const input = toolCall.input as { nodeId?: string; prompt?: string; title?: string }
      // 自动续跑请求要带上会话/模型(否则续请求落回默认会话)
      const continueOptions = { body: { model, thinking, sessionId: activeSessionId } }
      const node = input.nodeId ? rf.getNode(input.nodeId) : undefined
      if (!node) {
        void addToolOutput({
          tool: "update_node",
          toolCallId: toolCall.toolCallId,
          output: { ok: false, error: "节点不存在(可能已被删除)" },
          options: continueOptions,
        })
        return
      }
      const dd = node.data as typeof refNodeData
      const applied: string[] = []
      if (typeof input.prompt === "string") {
        if (dd.scriptNodeId && dd.assetId) patchAssetData(dd.scriptNodeId, dd.assetId, { imagePrompt: input.prompt })
        else if (dd.scriptNodeId && dd.shotId)
          patchShotPrompt(dd.scriptNodeId, dd.shotId, node.type === "image" ? { imagePrompt: input.prompt } : { videoPrompt: input.prompt })
        else rf.updateNodeData(node.id, { prompt: input.prompt })
        applied.push("prompt")
      }
      if (typeof input.title === "string") {
        rf.updateNodeData(node.id, { title: input.title })
        applied.push("title")
      }
      void addToolOutput({
        tool: "update_node",
        toolCallId: toolCall.toolCallId,
        output: { ok: true, applied },
        options: continueOptions,
      })
    },
  })

  const busy = status === "submitted" || status === "streaming"
  const uploading = attachments.some((a) => a.uploading)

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

  // 首次触发「/」时拉一次工作区技巧候选(缓存)
  async function ensureSkills() {
    if (allSkills.length > 0) return
    try {
      const r = await fetch(`/api/skills`)
      if (r.ok) setAllSkills(((await r.json()) as { skills?: SkillRef[] }).skills ?? [])
    } catch {
      /* 拉取失败不阻塞输入 */
    }
  }

  // 输入变化:检测末尾的 /query(行首或空格后的 /,query 无空格)→ 开技巧选择器
  function onInputChange(v: string) {
    setInput(v)
    const m = v.match(/(?:^|\s)\/([^\s/]*)$/)
    if (m) {
      void ensureSkills()
      setSkillMenu({ open: true, query: m[1], index: 0 })
    } else if (skillMenu.open) {
      setSkillMenu((s) => ({ ...s, open: false }))
    }
  }

  function addReferencedSkill(s: SkillRef) {
    setReferencedSkills((prev) => (prev.some((r) => r.id === s.id) ? prev : [...prev, { id: s.id, name: s.name }]))
    setInput((prev) => prev.replace(/\/[^\s/]*$/, "")) // 去掉刚输入的 /query
    setSkillMenu({ open: false, query: "", index: 0 })
  }

  const filteredSkills = skillMenu.open
    ? allSkills
        .filter(
          (s) =>
            !referencedSkills.some((r) => r.id === s.id) &&
            (skillMenu.query === "" || s.name.toLowerCase().includes(skillMenu.query.toLowerCase())),
        )
        // 按分类(管线顺序)分组展示,降低长列表的混乱感
        .sort((a, b) => skillCategoryOrder(a.category) - skillCategoryOrder(b.category))
        .slice(0, 10)
    : []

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

  async function send() {
    const text = input.trim()
    if ((!text && attachments.length === 0) || busy || uploading) return
    const files = attachments
      .filter((a) => !a.uploading)
      .map(({ type, url, mediaType, filename }) => ({ type, url, mediaType, filename }))
    const referencedSkillIds = referencedSkills.map((s) => s.id)
    // 节点引用:发送时序列化快照(提示词/输入/输出),Agent 据此答疑/优化/update_node 写回
    const nodeContext = await buildNodeContext().catch(() => undefined)
    setInput("")
    setAttachments([])
    setReferencedSkills([])
    setAgentNotice(null)
    scrollToBottom()
    void sendMessage(
      { text: text || "(见附件)", files },
      { body: { model, thinking, sessionId: activeSessionId, referencedSkillIds, nodeContext } },
    )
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
    setReferencedSkills([])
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
                说出想法,我会帮你在画布上创作。输入 <span className="font-mono text-ink">/</span> 可引用技巧库。试试:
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
      <div className="relative shrink-0 border-t border-border p-3">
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

        {/* 「/」技巧选择器(向上弹) */}
        {skillMenu.open && (
          <div className="absolute inset-x-3 bottom-full z-40 mb-2 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
            {filteredSkills.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-muted-foreground">
                {allSkills.length === 0 ? "工作区暂无技巧(去「技巧库」添加)" : "没有匹配的技巧"}
              </div>
            ) : (
              <ul className="flex flex-col">
                {filteredSkills.map((s, i) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => addReferencedSkill(s)}
                      onMouseEnter={() => setSkillMenu((m) => ({ ...m, index: i }))}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                        i === Math.min(skillMenu.index, filteredSkills.length - 1)
                          ? "bg-accent text-ink"
                          : "text-foreground/80",
                      )}
                    >
                      <Wand2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {skillCategoryLabel(s.category)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-border bg-background px-3 py-2.5 shadow-sm transition-colors focus-within:border-foreground focus-within:ring-1 focus-within:ring-foreground/15">
          {/* 节点引用 chip:画布选中节点后出现;Agent 将感知它的提示词/输入/输出,并可写回 */}
          {refNode && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-vermilion/30 bg-vermilion/5 py-0.5 pl-1 pr-1.5 text-xs text-ink">
                {refNodeData.url && refNode.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={refNodeData.url} alt="" className="h-5 w-5 rounded object-cover" />
                ) : refNode.type === "video" ? (
                  <Video className="h-3.5 w-3.5 text-vermilion" />
                ) : refNode.type === "script" ? (
                  <ScrollText className="h-3.5 w-3.5 text-vermilion" />
                ) : refNode.type === "text" ? (
                  <FileText className="h-3.5 w-3.5 text-vermilion" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5 text-vermilion" />
                )}
                <span className="max-w-40 truncate">{refNodeLabel}</span>
                <button
                  onClick={() => setNodeRef(null)}
                  className="text-muted-foreground transition-colors hover:text-ink"
                  title="取消引用"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </div>
          )}
          {referencedSkills.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {referencedSkills.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1 rounded-md border border-violet/30 bg-violet/10 py-0.5 pl-1.5 pr-1 text-xs text-violet"
                >
                  <Wand2 className="h-3 w-3 shrink-0" />
                  <span className="max-w-32 truncate">{s.name}</span>
                  <button
                    onClick={() => setReferencedSkills((prev) => prev.filter((r) => r.id !== s.id))}
                    aria-label="移除引用"
                    className="rounded p-0.5 hover:bg-violet/15"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (skillMenu.open && filteredSkills.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  setSkillMenu((s) => ({ ...s, index: (s.index + 1) % filteredSkills.length }))
                  return
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault()
                  setSkillMenu((s) => ({ ...s, index: (s.index - 1 + filteredSkills.length) % filteredSkills.length }))
                  return
                }
                if (e.key === "Enter") {
                  e.preventDefault()
                  addReferencedSkill(filteredSkills[Math.min(skillMenu.index, filteredSkills.length - 1)])
                  return
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  setSkillMenu((s) => ({ ...s, open: false }))
                  return
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            rows={2}
            placeholder="说点什么…(输入 / 引用技巧;Enter 发送)"
            className="min-h-[3rem] max-h-[6rem] w-full resize-y overflow-y-auto bg-transparent text-sm leading-relaxed text-ink outline-none [field-sizing:content] placeholder:text-muted-foreground/50"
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
