"use client"

// 画布右侧 Agent copilot 侧栏:接真实 Agent 模块(AI SDK useChat 流式对话)。
// 能力:流式对话 / 图片附件 / 停止 / 重新生成 / 新对话 / 模型与思考选择 / 配置(工具·skills) /
//   「/」引用技巧库(选中生成 chip,发送时把该技巧全文随本轮交给 Agent)。
// 后端与旧 chat 页共用同一套 API(/api/projects/[id]/chat··· + agent-config;技巧库为工作区级 /api/skills)。

import { Select } from "@/components/ui/select"
import { useCallback, useEffect, useRef, useState } from "react"
import { useChat } from "@ai-sdk/react"
import { useReactFlow } from "@xyflow/react"
import { useRun, RunCard } from "./agent/run-card"
import { DefaultChatTransport } from "ai"
import type { FileUIPart, UIMessage } from "ai"
import { useCanvasStore } from "./canvas-context"
import { gsap } from "gsap"
import {
  ArrowUp,
  EyeOff,
  History,
  Image as ImageIcon,
  Loader2,
  PanelRightClose,
  Plus,
  ScrollText,
  SlidersHorizontal,
  Square,
  SquarePen,
  Video,
  X,
  FileText,
  Wand2,
} from "lucide-react"
import { uid } from "@/lib/uid"

import { contractFor } from "./nodes/agent-contract"
import { useToast } from "@/components/ui/toast"
import { DEFAULT_AGENT_CONFIG, type AgentConfigData } from "@/lib/agent/config"
import { chatModelLabel, chatModelVision, resolveCanonicalModel } from "@/lib/ai/model-registry"
import { useSession } from "@/lib/auth-client"
import { BrandMark } from "@/components/brand-mark"
import { cn } from "@/lib/utils"
import { skillCategoryLabel, skillCategoryOrder } from "@/lib/skills/categories"
import {
  useStickToBottom,
  MessageRow,
  ModelMenu,
  AgentConfigModal,
  ChatSkeleton,
  ThinkingDots,
} from "./agent-chat-ui"

/// 服务端错误体是 {error:"…"};AI SDK 把响应原文塞进 Error.message,这里剥出来给人看
function serverErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "")
  try {
    const parsed = JSON.parse(raw) as { error?: unknown }
    if (typeof parsed?.error === "string" && parsed.error) return parsed.error
  } catch {
    /* 不是 JSON(网络错误等)就用原文 */
  }
  return raw.trim() || "对话出错,请重试"
}

type Attachment = FileUIPart & { uploading?: boolean }
type SkillRef = { id: string; name: string; category?: string }

/// 一次最多引用几个节点。上限不是怕模型读不下,是怕**序列化太贵**:
/// 每个媒体节点都要拉图、视频还要跑 ffmpeg 抽关键帧。6 个够覆盖一条 15 秒片子的全部镜头。
const MAX_NODE_REFS = 6

/// 一次发送最多附几张图。6 个节点 ×(参考图 + 输出图)能堆到二十几张,
/// 视觉 token 和响应时间都撑不住
const MAX_ATTACHED_IMAGES = 8

/// 单个节点最多附几张输入参考图(超过的不附,只在给模型的说明里提一句)
const MAX_REFS_PER_NODE = 3

/// 一条待附的素材。**UI 缩略图条和实际发送用的是同一份清单**
type AttachItem = {
  nodeId: string
  /// ref=输入参考图 / output=产出图 / frames=视频关键帧(发送时才抽,这里只占位)
  kind: "ref" | "output" | "frames"
  url: string
  /// 附件名,也是 UI 上显示的标签 —— 用户按它跟 Agent 指认
  label: string
  /// frames 专用:打算抽几张
  count?: number
}

export function CanvasAgentPanel({
  projectId,
  onClose,
}: {
  projectId: string
  onClose: () => void
}) {
  const toast = useToast()
  const [mode, setMode] = useState("chat")
  const [scope, setScope] = useState("refs")
  const [input, setInput] = useState("")
  const [model, setModel] = useState(() => resolveCanonicalModel("chat"))
  const [thinking, setThinking] = useState(true)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const historyButton = useRef<HTMLButtonElement>(null)
  const historyMenu = useRef<HTMLDivElement>(null)
  const skillList = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [sessions, setSessions] = useState<{ id: string; title: string; updatedAt: string }[]>([])
  const [loading, setLoading] = useState(true)
  const reactFlow = useReactFlow()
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
  // 监听捕获阶段，画布阻止冒泡时也能收起浮层。
  useEffect(() => {
    if (!sessionsOpen && !skillMenu.open && !configOpen) return
    function dismiss(event: Event) {
      const target = event.target as Node
      if (!historyButton.current?.contains(target) && !historyMenu.current?.contains(target)) setSessionsOpen(false)
      if (skillMenu.open && !skillList.current?.contains(target) && target !== composer.current) {
        setSkillMenu(prev => ({ ...prev, open: false }))
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return
      if (sessionsOpen) historyButton.current?.focus()
      setSessionsOpen(false)
      setConfigOpen(false)
      setSkillMenu(prev => ({ ...prev, open: false }))
    }
    document.addEventListener("pointerdown", dismiss, true)
    document.addEventListener("focusin", dismiss, true)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", dismiss, true)
      document.removeEventListener("focusin", dismiss, true)
      document.removeEventListener("keydown", escape)
    }
  }, [sessionsOpen, skillMenu.open, configOpen])

  const { scrollerRef, contentRef, scrollToBottom, detached } = useStickToBottom<HTMLDivElement, HTMLDivElement>()

  const { data: session } = useSession()
  const userName = session?.user?.name ?? "你"
  const userImage = session?.user?.image

  // ── 节点引用:画布选中节点(**可多选**)→ chips;发送带各自的快照;写入范围随本轮冻结 ──
  //
  // 为什么是「人选、Agent 读」而不是让 Agent 自己挑节点:
  //   ① 序列化要花钱(拉图、视频抽关键帧跑 ffmpeg),Agent 自选可能一次拉一堆;
  //   ② update_node 是**写**操作,认错节点就是静默改错东西 —— 这是爆炸半径问题,
  //      模型变强只降低概率、不降低代价;
  //   ③ 人选的节点无歧义,「把这个改一下」不需要它猜。
  const rf = useCanvasStore(s => s.graph)
  const selectedNodeIds = useCanvasStore(s => s.selectedNodeIds)
  const [nodeRefs, setNodeRefs] = useState<string[]>([])
  const [prevSel, setPrevSel] = useState("")
  const selKey = (selectedNodeIds ?? []).join(",")
  if (selKey !== prevSel) {
    // 渲染期同步(React 官方模式):跟随画布选择;全部取消选中时保留上一批 chip(✕ 手动移除)
    setPrevSel(selKey)
    if (selectedNodeIds && selectedNodeIds.length > 0) {
      setNodeRefs(selectedNodeIds.slice(0, MAX_NODE_REFS))
    }
  }

  // 画面附带开关(眼睛),**按节点各记一份**:只对带资源产出的节点(图片/视频)显示。
  // 开 = 发送时真喂画面(参考图 + 输出图直附;视频抽关键帧);关 = 不传图。
  //
  // **默认关。** 附画面是花钱的:视觉 token 贵,视频还要跑 ffmpeg 抽帧。
  // 大多数对话(改提示词、问结构)根本不需要看画面,不该默认替用户花这笔钱 ——
  // 要看的时候点一下眼睛,一次点一个节点,很清楚。
  // 成功附带过一次后自动合上:同一画面已进对话历史,后续消息没必要重复传。
  const [eyesOn, setEyesOn] = useState<string[]>([])
  const mediaOn = (id: string) => eyesOn.includes(id)
  const toggleEye = (id: string) =>
    setEyesOn((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  // 附件清单:**UI 展示和实际发送共用这一份**。
  // 分开算的话迟早会不一致 —— 而用户正是靠这排缩略图上的编号去跟 Agent 指认
  //(「第 2 张参考图那里改一下」),对不上就等于在骗他。
  const [attachPlan, setAttachPlan] = useState<AttachItem[]>([])
  const [planTruncated, setPlanTruncated] = useState(false)
  const planKey = `${nodeRefs.join(",")}|${eyesOn.join(",")}|${chatModelVision(model)}`
  // 引用了带画面的节点、但当前模型读不了图 —— 得在 UI 上说出来
  const visionBlocked =
    !chatModelVision(model) &&
    nodeRefs.some((id) => {
      const n = rf.getNode(id)
      return !!contractFor(n)?.getOutput
    })
  const [prevPlanKey, setPrevPlanKey] = useState("")

  /// 算出「这次发送会附哪些图、按什么顺序、叫什么名字」。
  /// 视频关键帧贵(跑 ffmpeg),清单里只占位,真抽在发送时
  async function buildAttachPlan(): Promise<{ items: AttachItem[]; truncated: boolean }> {
    if (!chatModelVision(model)) return { items: [], truncated: false }
    const items: AttachItem[] = []
    let budget = MAX_ATTACHED_IMAGES
    let truncated = false

    for (const [i, id] of nodeRefs.entries()) {
      if (!mediaOn(id)) continue
      const node = rf.getNode(id)
      const contract = node ? contractFor(node) : null
      if (!node || !contract) continue
      const tag = nodeRefs.length > 1 ? `引用${i + 1}·` : ""

      if (budget <= 0) {
        truncated = true
        break
      }

      // 参考图在前、产出在后 —— 和提示词里 @imageN 的顺序一致
      const refs = contract.getInputs ? await contract.getInputs({ node, rf, projectId }).catch(() => []) : []
      const usable = refs.slice(0, Math.min(budget, MAX_REFS_PER_NODE))
      if (refs.length > usable.length) truncated = true
      for (const [k, ref] of usable.entries()) {
        items.push({ nodeId: id, kind: "ref", url: ref.url, label: `${tag}参考图${k + 1}·${ref.label}` })
      }
      budget -= usable.length

      if (budget <= 0) {
        truncated = true
        break
      }
      const out = contract.getOutput ? await contract.getOutput({ node, rf, projectId }).catch(() => null) : null
      if (out?.kind === "image") {
        items.push({ nodeId: id, kind: "output", url: out.url, label: `${tag}输出图` })
        budget -= 1
      } else if (out?.kind === "video") {
        const count = Math.min(4, budget)
        items.push({ nodeId: id, kind: "frames", url: out.url, label: `${tag}关键帧`, count })
        budget -= count
      }
    }
    return { items, truncated }
  }

  useEffect(() => {
    if (planKey === prevPlanKey) return
    let alive = true
    void (async () => {
      const { items, truncated } = await buildAttachPlan()
      if (!alive) return
      setPrevPlanKey(planKey)
      setAttachPlan(items)
      setPlanTruncated(truncated)
    })()
    return () => {
      alive = false
    }
    // buildAttachPlan 读的就是 planKey 里那几样,不进依赖免得每次渲染都重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, prevPlanKey])

  // 视频关键帧缓存(videoUrl → 帧列表):同一视频再次开眼时不重复抽帧
  const keyframeCache = useRef<Map<string, { url: string; timestampSec: number }[]>>(new Map())

  /// 节点快照(契约驱动:每类节点自己决定怎么序列化)+ 各自的更新规范。
  /// 多个节点时逐份拼接并编号 —— 编号是给人看的,Agent 定位靠快照里的 nodeId
  async function buildNodeContext(): Promise<string | undefined> {
    if (nodeRefs.length === 0) return undefined
    const blocks: string[] = []
    for (const [i, id] of nodeRefs.entries()) {
      const node = rf.getNode(id)
      const contract = contractFor(node)
      if (!node || !contract) continue
      const snapshot = await contract.buildContext({ node, rf, projectId })
      blocks.push(`【引用 ${i + 1} · ${id}】\n${snapshot}`)
    }
    if (blocks.length === 0) return undefined
    return blocks.join("\n\n---\n\n")
  }

  const { messages, sendMessage, status, setMessages, stop, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: `/api/projects/${projectId}/chat` }),
    // 请求整体失败(4xx/5xx/断网)时流里不会有任何内容——不显式接住的话界面上只剩
    // 一条自己发的消息、毫无反馈。用 toast 把服务端的话喊出来;没配密钥的还给条去处。
    onError: (error) => {
      const message = serverErrorText(error)
      toast(
        message,
        "error",
        message.includes("密钥") ? { action: { href: "/settings", label: "去「设置 → AI 服务」填写 →" } } : undefined,
      )
    },
    onData: (part) => {
      if (part.type === "data-agent-run") {
        const event = part.data as { id: string; sessionId: string; status: string }
        if (event.sessionId === activeSessionId) setRun({ ...event, scope, mode })
      }
      if (part.type === "data-agent-status") {
        const d = part.data as { name?: string; kind?: string; attempt?: number; max?: number }
        if (d.kind === "tool") setAgentNotice("正在执行 " + d.name)
        if (d.kind === "retrying") setAgentNotice(`网络超时,正在重试(${d.attempt}/${d.max})…`)
      }
    },
  })

  const streaming = status === "submitted" || status === "streaming"
  const { run, setRun, control } = useRun(projectId, activeSessionId, streaming)
  const busy = streaming || run?.status === "running"
  const waiting = run?.status.startsWith("waiting_") ? run : null

  // 插话不新开请求循环，服务端接受后同步展示在当前消息流中。
  async function intervene(action: "steer" | "followUp") {
    const text = input.trim()
    if (!text) return
    if (await control(action, text)) {
      setInput("")
      setMessages(prev => [...prev, { id: uid(), role: "user", parts: [{ type: "text", text }] }])
      scrollToBottom()
    } else {
      toast("运行已结束，请重新发送", "error")
    }
  }

  // 点击工具卡片中的节点按钮，平滑聚焦并选中对应节点。
  const focusNode = useCallback((nodeId: string) => {
    const node = rf.getNode(nodeId)
    if (!node) {
      toast("画布中未找到该节点（可能尚未同步或已删除）")
      return
    }
    rf.onNodesChange(rf.getNodes().map(n => ({ type: "select" as const, id: n.id, selected: n.id === nodeId })))
    void reactFlow.fitView({ nodes: [{ id: nodeId }], duration: 300, maxZoom: 1.2, padding: 0.4 })
  }, [rf, reactFlow, toast])

  // 打开会话列表或切换到历史会话，切会话只改变观察对象。
  async function openSessions() {
    const next = !sessionsOpen
    setSessionsOpen(next)
    if (!next) return
    try {
      const r = await fetch(`/api/projects/${projectId}/chat/sessions`, { cache: "no-store" })
      if (!r.ok) return
      const p = (await r.json()) as { sessions?: { id: string; title: string; updatedAt: string }[] }
      setSessions(p.sessions ?? [])
    } catch { /* 忽略列表加载失败 */ }
  }

  async function switchSession(sessionId: string) {
    if (busy || sessionId === activeSessionId) {
      setSessionsOpen(false)
      return
    }
    setSessionsOpen(false)
    setLoading(true)
    setRun(null)
    try {
      const r = await fetch(`/api/projects/${projectId}/chat?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      if (!r.ok) throw new Error()
      const p = (await r.json()) as { sessionId: string; messages: UIMessage[] }
      setActiveSessionId(p.sessionId)
      setMessages(p.messages)
      requestAnimationFrame(() => requestAnimationFrame(scrollToBottom))
    } catch {
      toast("切换会话失败", "error")
    } finally {
      setLoading(false)
    }
  }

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
          if (p.config) setAgentConfig(p.config)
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
        if (!p.config) return
        setAgentConfig(p.config)
        if (p.config.model) setModel(resolveCanonicalModel("chat", p.config.model))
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

  // 方向键选到折叠区以外的技巧时，仅滚动候选列表。
  useEffect(() => {
    if (skillMenu.open) skillList.current?.querySelectorAll("button")[skillMenu.index]?.scrollIntoView({ block: "nearest" })
  }, [skillMenu.open, skillMenu.index])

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
    composer.current?.focus()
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
    // 节点引用:发送时序列化快照(提示词/输入/输出),Agent 据此答疑和规划
    let nodeContext = await buildNodeContext().catch(() => undefined)

    // 附件按**清单**发,清单就是 UI 上那一排缩略图(attachPlan)——
    // 一个来源、两个消费者,UI 和实际发出去的东西不可能对不上。
    // 用户看到「参考图2」是第几张,模型收到的就是第几张
    if (attachPlan.length > 0 && chatModelVision(model)) {
      const attached = new Set<string>()
      for (const item of attachPlan) {
        try {
          if (item.kind === "frames") {
            // 关键帧是发送时才抽的(跑 ffmpeg,贵),清单里只是占位
            let frames = keyframeCache.current.get(item.url)
            if (!frames) {
              setAgentNotice("正在抽取视频关键帧…")
              const res = await fetch(`/api/projects/${projectId}/keyframes`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ videoUrl: item.url, count: item.count ?? 4 }),
              })
              const j = (await res.json().catch(() => null)) as
                | { frames?: { url: string; timestampSec: number }[] }
                | null
              frames = j?.frames ?? []
              if (frames.length > 0) keyframeCache.current.set(item.url, frames)
            }
            for (const f of frames) {
              files.push({
                type: "file",
                url: f.url,
                mediaType: "image/jpeg",
                filename: `${item.label}@${f.timestampSec}s`,
              })
            }
            if (frames.length > 0) {
              nodeContext = `${nodeContext ?? ""}\n(${item.label}:${frames.length} 张,按时间顺序 ${frames.map((f) => `${f.timestampSec}s`).join(" / ")})`
              attached.add(item.nodeId)
            }
          } else {
            files.push({
              type: "file",
              url: item.url,
              mediaType: item.kind === "output" ? "image/png" : "image/png",
              filename: item.label,
            })
            nodeContext = `${nodeContext ?? ""}\n(已附上「${item.label}」)`
            attached.add(item.nodeId)
          }
        } catch {
          /* 单张失败不阻塞整条发送,其余照发 */
        }
      }
      if (planTruncated) {
        nodeContext = `${nodeContext ?? ""}\n(附件已达上限 ${MAX_ATTACHED_IMAGES} 张,更靠后节点的图没有附上)`
      }
      // 画面已进对话历史 → 自动合上这些节点的眼睛,后续消息不再重复附带
      if (attached.size > 0) setEyesOn((prev) => prev.filter((x) => !attached.has(x)))
    }

    setInput("")
    setAttachments([])
    setReferencedSkills([])
    setAgentNotice(null)
    scrollToBottom()
    void sendMessage(
      { text: text || "(见附件)", files },
      { body: { model, thinking, sessionId: activeSessionId, referencedSkillIds, nodeContext,
        mode: waiting?.mode ?? mode, scope, refs: nodeRefs, replyTo: waiting?.id } },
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
    setRun(null)
    setMessages([])
    setInput("")
    setReferencedSkills([])
    setEyesOn([]) // 新对话重置:眼睛全部合上,要看画面重新点
  }

  const lastMsg = messages[messages.length - 1]
  const lastAssistantHasText =
    lastMsg?.role === "assistant" && lastMsg.parts.some((p) => p.type === "text" && p.text.trim().length > 0)
  // 「在想」分两种情况,合起来才能保证**始终只有一个头像**:
  //   ① 助手消息还没建出来(status=submitted,最后一条还是用户的)→ 这里补一行
  //   ② 助手消息建出来了但还空着 → 由 MessageRow 在**那一行里**显示,这里不管
  // 只做 ① 会漏掉「消息建出来但半天不吐字」那段;两边都在外面渲染就会冒出两个头像(踩过)。
  //
  // 另外这个提示**不能只在有 agentNotice 时才显示**:那个 notice 只在抽帧之类的
  // 特定环节才设,平时是 null,于是发完消息界面一片空白,用户不知道到底发出去没有。
  // 名字别叫 thinking —— 那个已经是「模型深度思考开关」了,撞名会很难读
  const awaitingFirstRow = busy && lastMsg?.role !== "assistant"
  const showAgentNotice = !!agentNotice && busy && !lastAssistantHasText
  const isEmpty = !loading && messages.length === 0

  return (
    <div className="flex h-full w-full flex-col bg-card">
      {/* header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          {/* 顶栏头像:真品牌标,不是 lucide 的装饰图标 */}
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-ink ring-1 ring-foreground/[0.03]">
            <BrandMark className="h-3.5 w-3.5" />
          </span>
          <div className="leading-tight">
            <div className="text-sm font-medium text-ink">画布助手</div>
            <div className="text-[11px] text-muted-foreground">创作助手</div>
          </div>
        </div>
        <div className="relative flex items-center gap-0.5">
          <button
            onClick={() => void openSessions()}
            disabled={busy}
            ref={historyButton} aria-expanded={sessionsOpen} aria-label="历史会话"
            title="切换会话"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink disabled:opacity-40"
          >
            <History className="h-4 w-4" />
          </button>
          {sessionsOpen && (
            <div ref={historyMenu} className="absolute right-0 top-full z-40 mt-1.5 w-60 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
              {sessions.length === 0 ? (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">暂无历史会话</p>
              ) : (
                <ul className="max-h-64 overflow-y-auto">
                  {sessions.map(s => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => void switchSession(s.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                          s.id === activeSessionId ? "bg-accent font-medium text-ink" : "text-muted-foreground",
                        )}
                      >
                        <span className="truncate">{s.title || "新对话"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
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
            <div className="flex flex-col items-center justify-center px-4 pt-16 text-center">
              {/* 真品牌标(V 字标,同源 public/icon.svg),不是 lucide 的装饰图标。
                  不摆示例按钮:那三条谁都点不了第二次,而且它们暗示「只能做这三件事」,
                  反而把想象力框住了 */}
              <BrandMark className="h-10 w-10 text-ink" />
              <p className="mt-4 font-heading text-lg font-semibold tracking-tight text-ink">OpenTV</p>

              <div className="mt-6 max-w-[17rem] space-y-3 text-[13px] leading-[1.9] text-muted-foreground">
                <p className="text-ink">好片子始于一个具体的画面，不是一个漂亮的想法。</p>
                <p>
                  说出你看见的东西 —— 光从哪来、谁在画面里、
                  <br />
                  哪一秒不对劲。
                </p>
                <p className="text-muted-foreground/80">剩下的，我们一起把它拍出来。</p>
              </div>

              <div className="mt-8 h-px w-10 bg-border" />
              <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground/70">
                输入 <span className="font-mono text-ink">/</span> 引用技巧库 · 点中节点让我读它
              </p>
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
                onRegenerate={() => {
                  scrollToBottom()
                  void regenerate({ body: { sessionId: activeSessionId, model, thinking, mode, scope, refs: nodeRefs } })
                }}
                onFocusNode={focusNode}
              />
            ))
          )}

          {/* 发出去了但还没回字:占一行「在想」。有具体环节说明(如抽帧)就说那个,
              否则就是通用的思考态 —— 关键是**必须有东西动**,让人知道消息进去了 */}
          {awaitingFirstRow && (
            <div className="flex gap-2.5">
              <span className="mt-0.5 flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-ink">
                <BrandMark className="h-3 w-3" />
              </span>
              <div className="flex min-w-0 flex-1 items-center gap-2 pt-1 text-xs text-muted-foreground">
                {showAgentNotice ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {agentNotice}
                  </>
                ) : (
                  <ThinkingDots />
                )}
              </div>
            </div>
          )}

        </div>
      </div>

      {detached && <div className="relative flex justify-center">
        <button className="absolute bottom-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-ink shadow-md hover:bg-accent"
          onClick={scrollToBottom}>回到最新消息 ↓</button>
      </div>}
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
          <div ref={skillList} className="absolute inset-x-3 bottom-full z-40 mb-2 max-h-64 overflow-auto rounded-xl border border-border bg-card p-1 shadow-lg">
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
          {/* 节点引用 chips:画布选中的节点(可多选)。Agent 感知各自的提示词/输入/输出,并可写回 */}
          {nodeRefs.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {nodeRefs.map((id, i) => (
                <NodeRefChip
                  key={id}
                  nodeId={id}
                  index={nodeRefs.length > 1 ? i + 1 : null}
                  mediaOn={mediaOn(id)}
                  visionOk={chatModelVision(model)}
                  onToggleEye={() => toggleEye(id)}
                  onRemove={() => setNodeRefs((prev) => prev.filter((x) => x !== id))}
                />
              ))}
              {nodeRefs.length > 1 && (
                <button
                  onClick={() => setNodeRefs([])}
                  className="rounded-lg px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-ink"
                >
                  全部取消
                </button>
              )}
            </div>
          )}

          {/* 模型看不到画面时必须明说。否则用户点眼睛 → 什么都没发生 → 以为功能坏了。
              静默无反应比报错更糟:他会一直点 */}
          {visionBlocked && (
            <p className="mb-2 text-[10px] text-muted-foreground">
              {chatModelLabel(model)} 看不到图片，请选择支持图片输入的模型
            </p>
          )}

          {/* 附件清单:**按实际发送顺序**展示。用户靠这排编号跟 Agent 指认
              (「第 2 张参考图那里改一下」),所以它必须和真正发出去的一致 ——
              两边读的是同一个 attachPlan */}
          {attachPlan.length > 0 && (
            <div className="mb-2 rounded-lg border border-border/70 bg-muted/30 px-2 py-1.5">
              {/* 不写说明文字:编号 + 缩略图 + 标签已经说清了顺序,再解释一遍是啰嗦 */}
              <div className="flex flex-wrap gap-1.5">
                {attachPlan.map((item, i) => (
                  <span
                    key={`${item.nodeId}-${item.kind}-${i}`}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background py-0.5 pl-0.5 pr-1.5"
                    title={item.label}
                  >
                    <span className="grid h-4 w-4 shrink-0 place-items-center rounded bg-ink text-[9px] font-medium text-paper">
                      {i + 1}
                    </span>
                    {item.kind === "frames" ? (
                      <Video className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.url} alt="" className="h-5 w-5 rounded object-cover" />
                    )}
                    <span className="max-w-28 truncate text-[10px] text-muted-foreground">
                      {item.kind === "frames" ? `${item.label}×${item.count ?? 4}` : item.label}
                    </span>
                  </span>
                ))}
              </div>
              {planTruncated && (
                <p className="mt-1 text-[10px] text-muted-foreground">
                  超出 {MAX_ATTACHED_IMAGES} 项的部分只传文字
                </p>
              )}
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
          {waiting && !busy && (
            <RunCard
              run={waiting}
              cancel={() => void control("stop")}
              approve={() => void sendMessage(
                { text: "批准执行当前计划" },
                { body: { model, thinking, sessionId: activeSessionId, mode: "agent", replyTo: waiting.id, approval: true } },
              )}
              reply={(replyText) => void sendMessage(
                { text: replyText },
                { body: { model, thinking, sessionId: activeSessionId, mode: waiting.mode, scope: waiting.scope, refs: nodeRefs, replyTo: waiting.id } },
              )}
            />
          )}
          {run?.status === "interrupted" && !busy && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-vermilion/30 bg-vermilion/5 px-2.5 py-1.5 text-xs text-vermilion">
              <span>上次运行中断，请核对已保存的画布后再继续。</span>
              <button
                type="button"
                onClick={() => void sendMessage(
                  { text: "请先读取当前画布核对已完成步骤，再继续未完成的工作" },
                  { body: { model, thinking, sessionId: activeSessionId, mode: run.mode === "plan" ? "plan" : "agent", scope: run.scope, refs: nodeRefs } },
                )}
                className="shrink-0 font-medium underline"
              >
                核对并继续
              </button>
            </div>
          )}
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Select compact label="工作模式" disabled={busy || !!waiting} value={waiting?.mode ?? mode} onChange={next => setMode(next)}
              options={[{ value: "chat", label: "聊天" }, { value: "plan", label: "规划" }, { value: "agent", label: "执行" }]} />
            {(waiting?.mode ?? mode) !== "chat" && <Select compact label="编辑范围" disabled={busy || !!waiting}
              value={waiting?.scope ?? scope} onChange={next => setScope(next)}
              options={[{ value: "none", label: "仅建议" }, { value: "refs", label: "只改本轮引用" }, { value: "canvas", label: "整张画布" }]} />}
            {busy && run?.status === "running" && input.trim() && <>
              <button onClick={() => void intervene("steer")}>修改当前要求</button>
              <button onClick={() => void intervene("followUp")}>完成后再做</button>
            </>}
          </div>
          <textarea ref={composer}
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              // 中文输入法用回车确认候选词,而 keydown 比 compositionend 先到 ——
              // 不挡的话「选词」会被当成「发送」,打一半的话就飞出去了。
              // 所有回车行为(选技巧、发送)都要挡在这一句后面
              if (e.nativeEvent.isComposing) return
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
                  onClick={async () => {
                    if (run?.status === "running" && !await control("stop")) {
                      toast("停止请求未确认，请重试", "error")
                      return
                    }
                    await stop()
                  }}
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

/// 一个节点引用 chip。媒体节点(图片/视频)的图标本身是「画面附带」开关,**默认关**:
/// 点击在「灰色闭眼(只传文字,默认)⇄ 原图标(参考图 + 产出都喂给模型)」间切换。
/// 默认关是因为附画面要花钱,而大多数对话(改提示词、问结构)根本用不到画面。
function NodeRefChip({
  nodeId,
  index,
  mediaOn,
  visionOk,
  onToggleEye,
  onRemove,
}: {
  nodeId: string
  /// 多选时显示的序号(单选为 null)——和快照里的「引用 N/M」对得上,方便口头指认
  index: number | null
  mediaOn: boolean
  /// 当前文字模型能不能读图。不能读时眼睛置灰禁用 —— 让它「能点但没反应」是最糟的
  visionOk: boolean
  onToggleEye: () => void
  onRemove: () => void
}) {
  const node = useCanvasStore(s => s.graph.getNode(nodeId))
  const data = (node?.data ?? {}) as { title?: string; url?: string; filename?: string }
  const contract = contractFor(node)
  const label = data.title || data.filename || contract?.label || "节点"
  const hasMedia = !!contract?.getOutput
  if (!node) return null

  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-vermilion/30 bg-vermilion/5 py-0.5 pl-1 pr-1.5 text-xs text-ink">
      {index !== null && <span className="text-[10px] text-vermilion/70">{index}</span>}
      {hasMedia ? (
        <button
          onClick={onToggleEye}
          disabled={!visionOk}
          className="flex items-center justify-center transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-40"
          title={
            !visionOk
              ? "请选择支持图片输入的模型来读取画面"
              : mediaOn
                ? "画面附带:开——参考图 + 产出交给模型(视频抽关键帧)。发送后自动关闭"
                : "画面附带:关(默认)——不传图。点击开启:把参考图和产出交给模型,会多花视觉 token"
          }
        >
          {!mediaOn ? (
            <EyeOff className="h-3.5 w-3.5 text-muted-foreground/60" />
          ) : data.url && node.type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.url} alt="" className="h-5 w-5 rounded object-cover" />
          ) : node.type === "video" ? (
            <Video className="h-3.5 w-3.5 text-vermilion" />
          ) : (
            <ImageIcon className="h-3.5 w-3.5 text-vermilion" />
          )}
        </button>
      ) : node.type === "script" ? (
        <ScrollText className="h-3.5 w-3.5 text-vermilion" />
      ) : node.type === "text" ? (
        <FileText className="h-3.5 w-3.5 text-vermilion" />
      ) : (
        <ImageIcon className="h-3.5 w-3.5 text-vermilion" />
      )}
      <span className={cn("max-w-32 truncate", hasMedia && !mediaOn && "text-muted-foreground")}>
        {label}
      </span>
      <button
        onClick={onRemove}
        className="text-muted-foreground transition-colors hover:text-ink"
        title="取消引用"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  )
}
