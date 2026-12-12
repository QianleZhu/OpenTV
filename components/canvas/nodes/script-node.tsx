"use client"

// 脚本生成器节点:接文本(剧本/故事)→ 三段式生成分镜脚本
//   ① 确认镜头  ② 准备资产(人物/场景/道具)  ③ 合成提示词
// 生成结果持久化在 Storyboard 表(按 项目+节点),不放画布图 blob:
//   进节点先 GET 记录;running 轮询;done 显状态线;离开/刷新都不丢、能看进度。
// 空态给三种输入形式(目前仅「剧本生成分镜脚本」)。

import { memo, useCallback, useEffect, useRef, useState } from "react"
import { NodeToolbar, Position, useNodeConnections, useNodesData, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react"
import { ArrowRight, ArrowUp, Check, ChevronDown, Clapperboard, FileText, Image as ImageIcon, Images, Languages, List, Loader2, Palette, ScrollText, Sparkles, User, Wand2, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { uid } from "@/lib/uid"
import { modelOptions, resolveCanonicalModel } from "@/lib/ai/model-registry"
import type { AssetKind, ScriptAsset, ScriptData, Shot, StepSkills, StoryboardRecord } from "@/lib/script/types"
import { collectAssetRefs } from "@/lib/script/refs"
import { useCanvas, uploadMedia } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { isTextSource } from "./text-source"
import { HighlightArea } from "./highlight-area"
import { ScriptWorkbench } from "./script-workbench"
import { SkillPicker } from "./skill-picker"
import { useToast } from "@/components/ui/toast"

export type { AssetKind, ScriptAsset, ScriptData, Shot } from "@/lib/script/types"

const CHAT_MODELS = modelOptions("chat")

/// 新建脚本节点时组合框的默认文案(常见流程:接一个文本节点当剧本 → 这句作为指令)
const DEFAULT_PROMPT = "根据我上传的剧本生成一个完整的故事脚本"

/// 风格 = 一组技巧的命名捆绑(来自 /api/styles);选一个风格 = 把它的每步技巧填进选择
type StyleOption = { id: string; name: string; skills: StepSkills }

// 三种输入形式(目前仅「剧本生成分镜脚本」可用):
//   script    — 在前面自动接一个「文本」节点作剧本输入 + 组合框补提示词
//   character — 接 N 张图片(角色定妆)+ 提示词(即将开放)
//   manual    — 直接打开工作台自己写分镜(即将开放)
const SUGGESTIONS = [
  { icon: List, label: "剧本生成分镜脚本", mode: "script" as const },
  { icon: User, label: "角色生成分镜脚本", mode: "character" as const, soon: true },
  { icon: FileText, label: "自己编写分镜脚本", mode: "manual" as const, soon: true },
]

// 节点收起态的三段状态线(与工作台阶段一致)
const WB_STAGES = [
  { n: 1, label: "确认镜头" },
  { n: 2, label: "准备资产" },
  { n: 3, label: "合成提示词" },
] as const

function stripHtml(html: string) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function ScriptNodeInner({ id, data, selected }: NodeProps) {
  const toast = useToast()
  const { updateNodeData, addNodes, addEdges, getNode, getNodes } = useReactFlow()
  const { projectId } = useCanvas()
  const d = (data ?? {}) as ScriptData
  const [text, setText] = useState(DEFAULT_PROMPT)
  const [modelOpen, setModelOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [skillOpen, setSkillOpen] = useState(false)
  const [styles, setStyles] = useState<StyleOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true) // 初次 GET 记录
  const [sb, setSb] = useState<StoryboardRecord | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const justSubmitted = useRef(false)

  const model = resolveCanonicalModel("chat", d.model)
  const modelLabel = CHAT_MODELS.find((m) => m.value === model)?.label ?? "模型"
  const styleLabel = styles.find((s) => s.id === d.style)?.name ?? "风格"
  const skillCount =
    (d.skills?.script?.length ?? 0) +
    (d.skills?.shots?.length ?? 0) +
    (d.skills?.image?.length ?? 0) +
    (d.skills?.compose?.length ?? 0)

  // 拉工作区风格(含内置预置);选风格 = 把它的每步技巧填进本节点
  useEffect(() => {
    let alive = true
    fetch("/api/styles", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { styles: [] }))
      .then((data: { styles?: StyleOption[] }) => alive && setStyles(data.styles ?? []))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const running = sb?.status === "running"
  const hasResult = sb?.status === "done" && (sb.shots?.length ?? 0) > 0
  const stage = sb?.stage ?? 1
  // 阶段完成态:①镜头就绪 ②资产图齐 ③提示词全合成(状态线的 ✓ 按此判定,而非仅 stage 大小)
  const stageDone: Record<number, boolean> = {
    1: hasResult,
    2: !!sb && sb.assets.length > 0 && sb.assets.every((a) => a.imageUrl),
    3: !!sb && sb.shots.length > 0 && sb.shots.every((s) => s.videoPrompt),
  }

  // 入边 = 本节点的输入(节点本质是接收输入):
  //   文本节点 → 剧本;图片节点 → 参考图;资产组 → 资产图批量作为图片输入
  const connections = useNodeConnections({ handleType: "target", id })
  const sources = useNodesData(connections.map((c) => c.source))
  const inputText = sources
    .filter((s) => isTextSource(s?.type))
    .map((s) => stripHtml(((s?.data as { content?: string } | undefined)?.content) ?? ""))
    .filter(Boolean)
    .join("\n\n")
  const hasInput = inputText.length > 0
  // 图片输入:直连的图片节点 + (接了资产组时)资产组里的有图资产
  const inputImages: { url: string; name: string }[] = [
    ...sources
      .filter((s) => s?.type === "image")
      .map((s) => {
        const dd = (s?.data ?? {}) as { url?: string; title?: string; filename?: string }
        return dd.url ? { url: dd.url, name: dd.title || dd.filename || "图片" } : null
      })
      .filter((x): x is { url: string; name: string } => !!x),
    ...(sources.some((s) => s?.type === "assetGroup")
      ? (sb?.assets ?? [])
          .filter((a) => a.imageUrl)
          .map((a) => ({ url: a.imageUrl!, name: a.name }))
      : []),
  ]

  const loadStoryboard = useCallback(async (): Promise<StoryboardRecord | null> => {
    const res = await fetch(`/api/projects/${projectId}/storyboard?nodeId=${id}`, { cache: "no-store" })
    if (!res.ok) return null
    return (await res.json()) as StoryboardRecord | null
  }, [projectId, id])

  // 进节点:读一次记录(running/done/error/无)
  useEffect(() => {
    let alive = true
    loadStoryboard()
      .then((rec) => {
        if (!alive) return
        if (rec) {
          setSb(rec)
          // 回填上次的提示词(指令)到输入框(用户还没改过默认文案时)
          if (rec.instruction) setText((t) => (t === DEFAULT_PROMPT ? rec.instruction! : t))
        }
        setLoading(false)
      })
      .catch(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [loadStoryboard])

  // running 时轮询,直到 done/error;若是本会话刚提交的,完成后自动打开工作台
  useEffect(() => {
    if (sb?.status !== "running") return
    let alive = true
    const iv = setInterval(async () => {
      const rec = await loadStoryboard()
      if (!alive || !rec) return
      setSb(rec)
      if (rec.status !== "running" && justSubmitted.current) {
        justSubmitted.current = false
        if (rec.status === "done") setOpen(true)
        if (rec.status === "error") setErr(rec.error ?? "生成失败")
      }
    }, 2000)
    return () => {
      alive = false
      clearInterval(iv)
    }
  }, [sb?.status, loadStoryboard])

  // 提交:剧本(接入文本优先,否则组合框文字)→ 启动服务端生成任务(持久化,轮询进度)。
  // 既有接入文本又有组合框文字时,组合框文字作为「额外要求」。
  const submit = async () => {
    if (running) return
    const script = (inputText || text).trim()
    if (!script) return
    // 已有分镜时再发送 = 重新生成脚本(覆盖现有分镜/资产),先确认
    if (hasResult && !window.confirm("重新生成会覆盖当前的分镜与资产,继续吗?")) return
    const instruction = hasInput ? text.trim() : ""
    setErr(null)
    justSubmitted.current = true
    setSb({ status: "running", story: script, instruction: instruction || null, model: model ?? null, stage: 1, shots: [], assets: [], error: null })
    try {
      const res = await fetch(`/api/projects/${projectId}/storyboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: id, script, instruction, model, skills: d.skills }),
      })
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(j?.error || "生成失败")
      }
      const rec = (await res.json()) as StoryboardRecord
      setSb(rec) // 提示词保留在输入框(composer 常驻,可改后重新生成)
    } catch (e) {
      const message = e instanceof Error ? e.message : "生成失败"
      setErr(message)
      toast(
        message,
        "error",
        message.includes("密钥")
          ? { action: { href: "/settings", label: "去「设置 → AI 服务」填写 →" } }
          : undefined,
      )
      justSubmitted.current = false
      setSb(null)
    }
  }

  // 工作台的编辑落库:阶段切换 / 分镜编辑 / 资产编辑,乐观更新本地再 PATCH。
  const applyPatch = async (patch: { stage?: number; shots?: Shot[]; assets?: ScriptAsset[] }) => {
    setSb((prev) =>
      prev
        ? {
            ...prev,
            ...(typeof patch.stage === "number" ? { stage: patch.stage } : {}),
            ...(patch.shots ? { shots: patch.shots } : {}),
            ...(patch.assets ? { assets: patch.assets } : {}),
          }
        : prev,
    )
    try {
      await fetch(`/api/projects/${projectId}/storyboard`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: id, ...patch }),
      })
    } catch {
      /* 编辑落库失败静默(下次读会纠正) */
    }
  }

  // 阶段2 资产:改名/改提示词/上传图 → 精准 patchAsset;生图 → 调生图接口(服务端写回)。
  const patchAssetLocal = async (assetId: string, patch: Partial<ScriptAsset>) => {
    setSb((prev) =>
      prev ? { ...prev, assets: prev.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)) } : prev,
    )
    try {
      await fetch(`/api/projects/${projectId}/storyboard`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: id, assetId, asset: patch }),
      })
    } catch {
      /* 静默:下次读会纠正 */
    }
  }

  const generateAsset = async (
    assetId: string,
    opts?: { model?: string; prompt?: string; refImages?: string[] },
  ) => {
    const asset = sb?.assets.find((a) => a.id === assetId)
    if (!asset) return
    const prompt = (opts?.prompt || asset.imagePrompt || asset.description || asset.name || "").trim()
    const res = await fetch(`/api/projects/${projectId}/storyboard/asset-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: id, assetId, prompt, model: opts?.model, imageUrls: opts?.refImages }),
    })
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null
      throw new Error(j?.error || "生成失败")
    }
    const { imageUrl } = (await res.json()) as { imageUrl: string }
    setSb((prev) =>
      prev ? { ...prev, assets: prev.assets.map((a) => (a.id === assetId ? { ...a, imageUrl } : a)) } : prev,
    )
    spawnGroup("assetGroup") // 生成出第一张资产图就自动拉出资产组(已存在则跳过)
  }

  const uploadAsset = async (assetId: string, file: File) => {
    const r = await uploadMedia(projectId, file)
    await patchAssetLocal(assetId, { imageUrl: r.url })
    spawnGroup("assetGroup")
  }

  // 从资产库挑一张已有的图当这个资产的形象(常见于人物:定妆图早就存过了,不必重生成)。
  // 和上传走同一条路 —— 落 imageUrl + 拉出资产组,于是画布上自动出现这张图的节点
  // 并连到本脚本节点(ensureAssetNodes 里每个资产节点都有 source→本节点 的边)
  const pickAssetImage = async (assetId: string, url: string) => {
    await patchAssetLocal(assetId, { imageUrl: url })
    spawnGroup("assetGroup")
  }

  // 上传参考图(img2img):只回 URL,不改 imageUrl
  const uploadRef = async (file: File) => {
    const r = await uploadMedia(projectId, file)
    return r.url
  }

  // 新增一个资产(追加到 assets),返回新 id 供工作台打开抽屉编辑
  const addAssetHandler = async (kind: AssetKind): Promise<string> => {
    const label = kind === "character" ? "人物" : kind === "scene" ? "场景" : "道具"
    const newAsset: ScriptAsset = {
      id: `a-${uid().slice(0, 8)}`,
      kind,
      name: `新${label}`,
      description: "",
      imagePrompt: "",
    }
    setSb((prev) => (prev ? { ...prev, assets: [...prev.assets, newAsset] } : prev))
    try {
      await fetch(`/api/projects/${projectId}/storyboard`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: id, addAsset: newAsset }),
      })
    } catch {
      /* 静默:下次读会纠正 */
    }
    return newAsset.id
  }

  // 阶段3:为某个分镜合成最终提示词(服务端生成 + 写回,返回后更新本地)
  const composeShot = async (shotId: string, model?: string) => {
    const res = await fetch(`/api/projects/${projectId}/storyboard/compose`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: id, shotId, model, skills: d.skills?.compose }),
    })
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null
      throw new Error(j?.error || "合成失败")
    }
    const { imagePrompt, videoPrompt } = (await res.json()) as { imagePrompt: string; videoPrompt: string }
    setSb((prev) =>
      prev
        ? { ...prev, shots: prev.shots.map((s) => (s.id === shotId ? { ...s, imagePrompt, videoPrompt } : s)) }
        : prev,
    )
  }

  const deleteAssetHandler = async (assetId: string) => {
    setSb((prev) => (prev ? { ...prev, assets: prev.assets.filter((a) => a.id !== assetId) } : prev))
    try {
      await fetch(`/api/projects/${projectId}/storyboard`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: id, removeAssetId: assetId }),
      })
    } catch {
      /* 静默 */
    }
  }

  // ── 组 = 批量执行的壳;实体是统一的图片/视频节点(绑定 data),引用 = 连线 ──
  // 布局常量按真实节点尺寸:图片节点 320 宽 ≈220 高;视频节点 380 宽 ≈260 高。
  // 子节点只挂 parentId(随壳拖动),不设 extent —— 允许拖出壳(拖出即自动脱离,见画布 onNodeDragStop)。
  const IMG_W = 320
  const IMG_H = 230
  const VID_W = 380
  const VID_H = 270
  const GAP = 16
  const HEAD = 40

  /// 确保资产图子节点存在(不存在则拉出资产组壳 + 每个资产一个 assetImage 节点,
  /// 各自连线到脚本节点 = 被脚本引用)。返回 assetId → nodeId 映射,供分镜图/视频连引用线。
  const ensureAssetNodes = (): Record<string, string> => {
    // 资产图 = 图片节点(带 assetId 绑定);兼容旧类型名 assetImage
    const existing = getNodes().filter(
      (n) =>
        (n.type === "image" || n.type === "assetImage") &&
        (n.data as { scriptNodeId?: string; assetId?: string }).scriptNodeId === id &&
        !!(n.data as { assetId?: string }).assetId,
    )
    if (existing.length > 0) {
      return Object.fromEntries(existing.map((n) => [(n.data as { assetId?: string }).assetId ?? "", n.id]))
    }
    const assets = sb?.assets ?? []
    if (assets.length === 0) return {}
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const cols = 2
    const rows = Math.ceil(assets.length / cols)
    const shellW = GAP + cols * (IMG_W + GAP)
    const shellH = HEAD + rows * (IMG_H + GAP) + GAP
    const shellId = uid()
    const nodes: Node[] = [
      {
        id: shellId,
        type: "assetGroup",
        position: { x: pos.x - shellW - 220, y: pos.y - 80 },
        data: { scriptNodeId: id, title: "资产组" },
        width: shellW,
        height: shellH,
      },
    ]
    const edges: Edge[] = []
    const map: Record<string, string> = {}
    assets.forEach((a, i) => {
      const nid = uid()
      map[a.id] = nid
      nodes.push({
        id: nid,
        type: "image", // 资产图就是图片节点(assetId 绑定 → 读写 Storyboard 记录)
        parentId: shellId, // 随壳拖动;不设 extent,允许拖出壳(拖出自动脱离)
        position: { x: GAP + (i % cols) * (IMG_W + GAP), y: HEAD + Math.floor(i / cols) * (IMG_H + GAP) },
        data: { scriptNodeId: id, assetId: a.id },
      })
      edges.push({ id: `e-${nid}-${id}`, source: nid, target: id, type: "flow", zIndex: -1 })
    })
    addNodes(nodes)
    addEdges(edges)
    return map
  }

  /// 拉出分镜图组 / 分镜视频组:壳 + 每镜一个子节点;每个子节点与它引用的资产图节点连线。
  const spawnShotGroup = (kind: "frames" | "videos") => {
    const exists = getNodes().some(
      (n) =>
        n.type === "shotGroup" &&
        (n.data as { scriptNodeId?: string; kind?: string }).scriptNodeId === id &&
        (n.data as { kind?: string }).kind === kind,
    )
    if (exists) return
    const shots = sb?.shots ?? []
    if (shots.length === 0) return
    const assetMap = ensureAssetNodes() // 引用线依赖资产图节点,先保证存在
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const cols = 3
    const rows = Math.ceil(shots.length / cols)
    const cw = kind === "frames" ? IMG_W : VID_W
    const ch = kind === "frames" ? IMG_H : VID_H
    const shellW = GAP + cols * (cw + GAP)
    const shellH = HEAD + rows * (ch + GAP) + GAP
    const shellId = uid()
    const nodes: Node[] = [
      {
        id: shellId,
        type: "shotGroup",
        position: { x: pos.x + 560, y: kind === "frames" ? pos.y - shellH - 80 : pos.y + 320 },
        data: { scriptNodeId: id, kind, title: kind === "frames" ? "分镜图组" : "分镜视频组" },
        width: shellW,
        height: shellH,
      },
    ]
    const edges: Edge[] = [{ id: `e-${id}-${shellId}`, source: id, target: shellId, type: "flow", zIndex: -1 }]
    shots.forEach((s, i) => {
      const nid = uid()
      nodes.push({
        id: nid,
        // 分镜图=图片节点、分镜视频=视频节点(shotId 绑定 → 读写 Storyboard 记录)
        type: kind === "frames" ? "image" : "video",
        parentId: shellId, // 随壳拖动;不设 extent,允许拖出壳(拖出自动脱离)
        position: { x: GAP + (i % cols) * (cw + GAP), y: HEAD + Math.floor(i / cols) * (ch + GAP) },
        data: { scriptNodeId: id, shotId: s.id },
      })
      // 引用连线:该镜提示词里引用到的资产图节点 → 本子节点
      const prompt = (kind === "frames" ? s.imagePrompt : s.videoPrompt) ?? ""
      for (const ref of collectAssetRefs(prompt, sb?.assets ?? [])) {
        const src = assetMap[ref.asset.id]
        if (src) edges.push({ id: `e-${src}-${nid}`, source: src, target: nid, type: "flow", zIndex: -1 })
      }
    })
    addNodes(nodes)
    addEdges(edges)
  }

  const spawnGroup = (type: "assetGroup" | "shotGroup", kind?: "frames" | "videos") => {
    if (type === "assetGroup") ensureAssetNodes()
    else if (kind) spawnShotGroup(kind)
  }

  // 「剧本生成分镜脚本」:在本节点前面(左侧)自动建一个文本节点并连到输入端口
  const attachScriptInput = () => {
    if (connections.length > 0) {
      taRef.current?.focus() // 已接入文本,不再重复创建
      return
    }
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const textId = uid()
    addNodes({
      id: textId,
      type: "text",
      position: { x: pos.x - 400, y: pos.y },
      width: 340,
      height: 260,
      data: { title: "剧本", content: "" },
    })
    addEdges({ id: `e-${textId}-${id}`, source: textId, target: id, type: "flow", zIndex: -1 })
    setTimeout(() => taRef.current?.focus(), 0)
  }

  const wbData: ScriptData = {
    story: sb?.story,
    shots: sb?.shots,
    assets: sb?.assets,
    stage: (sb?.stage ?? 1) as 1 | 2 | 3,
  }

  return (
    <div className="relative w-[440px]">
      {/* 顶部工具栏:从脚本节点拉出组(资产组 / 分镜图组 / 分镜视频组) */}
      {hasResult && (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              onClick={() => spawnGroup("assetGroup")}
              className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent"
              title="展示资产设定图,连到本节点"
            >
              <Images className="h-3.5 w-3.5" />
              资产组
            </button>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <button
              onClick={() => spawnGroup("shotGroup", "frames")}
              className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent"
              title="拉出分镜图组:骨架格子,单格/整组生成分镜图"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              批量生成分镜
            </button>
            <button
              onClick={() => spawnGroup("shotGroup", "videos")}
              className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent"
              title="拉出分镜视频组:骨架格子,单格/整组调 Seedance 生成"
            >
              <Clapperboard className="h-3.5 w-3.5" />
              批量生视频
            </button>
          </div>
        </NodeToolbar>
      )}
      <div
        className={cn(
          "flex w-full cursor-grab flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        {/* 头部 */}
        <div className="flex shrink-0 cursor-grab items-center gap-1.5 border-b border-border px-3 py-2 active:cursor-grabbing">
          <ScrollText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-xs font-medium text-ink">脚本生成器</span>
          {hasInput && !hasResult && !running && (
            <span className="ml-auto flex items-center gap-1 rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
              已接入文本
            </span>
          )}
        </div>

        {/* 主体:加载中 / 生成中 / 已生成状态线 / 空态建议 */}
        <div className="min-h-0 px-4 pb-2 pt-5">
          {loading && !sb ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground/60">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : running ? (
            <div className="flex flex-col items-center gap-3 py-8 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-vermilion" />
              <span className="text-sm text-ink">正在生成分镜脚本…</span>
              <span className="text-xs text-muted-foreground/60">提炼资产 · 拆分镜 · 校对,多步生成中</span>
            </div>
          ) : hasResult ? (
            <div className="flex flex-col items-center gap-5 pb-2">
              {/* 输入条:本节点通过连线接收的输入——剧本文本 chip + 图片输入缩略图(编号)。
                  图片来自直连的图片节点/资产组(输入即所见);点击进工作台 */}
              <div className="nodrag flex w-full flex-wrap items-center gap-1.5 px-1">
                {(hasInput || sb?.story) && (
                  <button
                    onClick={() => setOpen(true)}
                    title={inputText || sb?.story || "剧本"}
                    className="relative flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:border-foreground/30"
                  >
                    <FileText className="h-4 w-4" />
                    <span className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[9px] font-medium text-paper">
                      1
                    </span>
                  </button>
                )}
                {inputImages.map((img, i) => (
                  <button
                    key={`${img.url}-${i}`}
                    onClick={() => setOpen(true)}
                    title={img.name}
                    className="relative h-11 w-11 overflow-hidden rounded-lg border border-border transition-colors hover:border-foreground/30"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.url} alt={img.name} className="h-full w-full object-cover" />
                    <span className="absolute -left-0 top-0 flex h-4 w-4 items-center justify-center rounded-br-lg bg-foreground/60 text-[9px] font-medium text-paper backdrop-blur-sm">
                      {i + 1}
                    </span>
                  </button>
                ))}
              </div>
              {/* 三段状态线(✓ 按各阶段真实完成态判定,而非仅 stage 进度) */}
              <div className="flex items-start justify-center">
                {WB_STAGES.map((st, i) => {
                  const done = st.n < stage || !!stageDone[st.n]
                  const current = st.n === stage && !done
                  return (
                    <div key={st.n} className="flex items-center">
                      <div className="flex flex-col items-center gap-1.5">
                        <span
                          className={cn(
                            "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold",
                            done ? "bg-vermilion text-paper" : current ? "bg-ink text-paper" : "border border-border text-muted-foreground",
                          )}
                        >
                          {done ? <Check className="h-4 w-4" /> : st.n}
                        </span>
                        <span className={cn("text-[11px]", done || current ? "text-ink" : "text-muted-foreground")}>{st.label}</span>
                      </div>
                      {i < WB_STAGES.length - 1 && <span className="mx-2 mt-3.5 h-px w-10 bg-border" />}
                    </div>
                  )
                })}
              </div>
              {/* 打开工作台 */}
              <button
                onClick={() => setOpen(true)}
                className="nodrag flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90"
              >
                打开脚本节点
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-5">
              {/* 空态插画:几条淡淡的分镜条 */}
              <div className="flex w-24 flex-col items-center gap-1.5 py-1 opacity-40">
                <span className="h-1.5 w-full rounded-full bg-muted-foreground/40" />
                <span className="h-1.5 w-full rounded-full bg-muted-foreground/40" />
                <span className="h-1.5 w-2/3 self-start rounded-full bg-muted-foreground/40" />
              </div>
              <div className="w-full">
                <p className="mb-1 px-1 text-xs text-muted-foreground">尝试:</p>
                <div className="flex flex-col">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s.label}
                      disabled={s.soon}
                      onClick={() => {
                        if (s.mode === "script") attachScriptInput()
                      }}
                      className={cn(
                        "nodrag flex items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors",
                        s.soon ? "cursor-not-allowed text-muted-foreground/50" : "text-ink hover:bg-accent",
                      )}
                    >
                      <s.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1">{s.label}</span>
                      {s.soon && <span className="text-[10px] text-muted-foreground/50">即将开放</span>}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 组合框:常驻(生成中除外)——已生成时也能看提示词/换模型/重新生成脚本 */}
        {!loading && !running && (
          <div className="nodrag nowheel border-t border-border p-2.5">
            {err && <p className="mb-1.5 px-1.5 text-xs text-destructive">{err}</p>}
            <HighlightArea
              taRef={taRef}
              value={text}
              names={(sb?.assets ?? []).map((a) => a.name)}
              onChange={setText}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submit()
                }
              }}
              rows={2}
              resizable={false}
              placeholder="描述剧情片段、故事,为你生成分镜脚本"
              className="nodrag nowheel"
              padClass="px-1.5 py-1 text-sm leading-relaxed"
            />
            <div className="mt-1.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {/* 模型选择 */}
                <div className="relative">
                  <button
                    onClick={() => setModelOpen((o) => !o)}
                    className="nodrag flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-ink"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {modelLabel}
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  {modelOpen && (
                    <div className="absolute bottom-full left-0 z-10 mb-1.5 max-h-64 w-56 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg">
                      {CHAT_MODELS.map((m) => (
                        <button
                          key={m.value}
                          onClick={() => {
                            updateNodeData(id, { model: m.value })
                            setModelOpen(false)
                          }}
                          className={cn(
                            "flex w-full items-center rounded-lg px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                            m.value === model ? "text-ink" : "text-muted-foreground",
                          )}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {/* 风格包选择 */}
                <div className="relative">
                  <button
                    onClick={() => setStyleOpen((o) => !o)}
                    className="nodrag flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-ink"
                  >
                    <Palette className="h-3.5 w-3.5" />
                    {styleLabel}
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  {styleOpen && (
                    <div className="absolute bottom-full left-0 z-10 mb-1.5 max-h-64 w-56 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg">
                      {styles.length === 0 && (
                        <p className="px-3 py-2 text-xs text-muted-foreground/60">加载中…</p>
                      )}
                      {styles.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            // 选风格 = 把它的每步技巧填进本节点(用户之后仍可用「技巧」微调)
                            updateNodeData(id, { style: s.id, skills: s.skills })
                            setStyleOpen(false)
                          }}
                          className={cn(
                            "flex w-full items-center rounded-lg px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                            s.id === d.style ? "text-ink" : "text-muted-foreground",
                          )}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {/* 参考技巧(每步可选) */}
                <button
                  onClick={() => setSkillOpen(true)}
                  className="nodrag flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-ink"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  技巧
                  {skillCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-vermilion px-1 text-[10px] font-medium text-paper">
                      {skillCount}
                    </span>
                  )}
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                <Languages className="h-4 w-4 text-muted-foreground/50" />
                <span className="flex items-center gap-0.5 text-xs text-muted-foreground/50">
                  <Zap className="h-3 w-3" />6
                </span>
                <button
                  onClick={() => void submit()}
                  disabled={!text.trim() && !hasInput}
                  className="nodrag flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
                  title={hasResult ? "重新生成脚本(覆盖当前分镜/资产)" : "生成分镜脚本"}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <NodePorts />

      {skillOpen && (
        <SkillPicker
          value={d.skills ?? {}}
          onChange={(v) => updateNodeData(id, { skills: v })}
          onClose={() => setSkillOpen(false)}
        />
      )}

      {open && (
        <ScriptWorkbench
          projectId={projectId}
          data={wbData}
          onClose={() => setOpen(false)}
          onChange={(patch) =>
            void applyPatch({ stage: patch.stage, shots: patch.shots, assets: patch.assets })
          }
          onPatchAsset={(assetId, patch) => void patchAssetLocal(assetId, patch)}
          onGenerateAsset={generateAsset}
          onUploadAsset={uploadAsset}
          onPickAssetImage={pickAssetImage}
          onUploadRef={uploadRef}
          onAddAsset={addAssetHandler}
          onDeleteAsset={deleteAssetHandler}
          onComposeShot={composeShot}
          onBatchVideo={() => {
            setOpen(false)
            spawnGroup("shotGroup", "videos")
          }}
        />
      )}
    </div>
  )
}

export const ScriptNode = memo(ScriptNodeInner)
