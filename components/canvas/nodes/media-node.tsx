"use client"

// 统一媒体节点:图片(AI 生图/上传)/ 视频(AI 生视频/上传)/ 音频(上传)。
// 「分镜视频就是视频节点、资产图/分镜图就是图片节点」——同一组件,按 data 里的绑定决定数据源:
//   · 绑定 assetId              → 资产设定图(读写 Storyboard 记录,生成走 /storyboard/asset-image)
//   · 绑定 shotId(图片节点)   → 分镜图(shot.imagePrompt / frameUrl,走 /storyboard/frame)
//   · 绑定 shotId(视频节点)   → 分镜视频(shot.videoPrompt / videoUrl,走 /storyboard/video)
//   · 无绑定                    → 独立生成节点(node.data,走 /generate/*)
// 样式对齐 LibTV:标题浮在卡片上方、卡片=纯媒体;选中时下方浮出 composer
// (chips 占位 + 参考图/资产图锚定 + 提示词(资产名高亮)+ 参数条 + 发送)。

import { memo, useRef, useState, type ComponentType } from "react"
import { createPortal } from "react-dom"
import { NodeToolbar, Position, useNodeConnections, useNodesData, useReactFlow, type NodeProps } from "@xyflow/react"
import {
  ArrowUp,
  AudioLines,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  Crop,
  Download,
  Eraser,
  Expand,
  FileText,
  Film,
  Gauge,
  Grid3x3,
  Image as ImageIcon,
  ImagePlay,
  Languages,
  LayoutGrid,
  Loader2,
  MapPin,
  Maximize2,
  Music,
  PencilLine,
  Plus,
  Rotate3d,
  ScanLine,
  Scissors,
  Settings2,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
  UserRound,
  Video,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { uid } from "@/lib/uid"
import { modelOptions, videoModelOptions, videoDurationRange } from "@/lib/ai/model-registry"
import { anchorPrompt, collectAssetRefs, refUrls } from "@/lib/script/refs"
import { useCanvas, uploadMedia } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { Dropdown, RichDropdown } from "./dropdown"
import { HighlightArea } from "./highlight-area"
import { MediaLightbox } from "./media-lightbox"
import { ImageAnnotator } from "./image-annotator"
import {
  generateAssetMedia,
  generateShotMedia,
  patchAssetData,
  patchShotPrompt,
  useStoryboard,
} from "./storyboard-store"
import { useToast } from "@/components/ui/toast"

type MediaKind = "image" | "video" | "audio"
type MediaData = {
  title?: string
  url?: string
  mediaType?: string
  filename?: string
  // 生成配置(节点级,随画布持久化)
  prompt?: string
  model?: string
  mode?: "t2v" | "ref" | "i2v" // 视频生成模式:文生视频 / 全能参考 / 首尾帧
  aspectRatio?: string
  quality?: string // 视频分辨率:480p / 720p / 1080p
  resolution?: string // 生图画质:1K / 2K / 4K
  duration?: number
  audio?: boolean
  uploaded?: boolean // 右键上传的展示节点(非 AI 生成节点):不显示 composer
  // 画面推演/图生图:固化的源参考图(不依赖连线读取,绑定源图也能用)
  seedUrl?: string
  seedName?: string
  // 绑定(来自脚本节点的实体):有绑定则数据源是 Storyboard 记录
  scriptNodeId?: string
  assetId?: string
  shotId?: string
}
type Icon = ComponentType<{ className?: string }>

const IMAGE_MODELS = modelOptions("image")
const ASPECTS = ["16:9", "9:16", "1:1"].map((v) => ({ value: v, label: v }))
const QUALITIES = ["480p", "720p", "1080p"].map((v) => ({ value: v, label: v })) // 视频分辨率
const IMAGE_RESOLUTIONS = ["1K", "2K", "4K"].map((v) => ({ value: v, label: v })) // 生图画质(resolution)
/// 视频生成模式(对齐 LibTV;灰显的是占位,后续接)
/// 画面推演:以源图为参考、图生图,基于物理逻辑推进/回溯时间(对齐 LibTV「九宫格」里的画面推演)
const EVOLVE_PRESETS = [
  {
    key: "after3",
    label: "画面推演 · 3秒后",
    prompt:
      "参考这张图,基于物理逻辑与场景动势,推演 3 秒后的画面:主体动作的自然延续与必然结果(惯性、受力、运动轨迹),环境随之演变(烟尘/水花/光影/碎屑的延续),保持角色、场景、配色与画风完全一致,只推进时间,不改设定。",
  },
  {
    key: "before5",
    label: "画面推演 · 5秒前",
    prompt:
      "参考这张图,基于物理逻辑,回溯推演 5 秒前的画面:导致当前状态的前一刻(动作起因、主体所处的上一姿态与位置、环境的前序状态),保持角色、场景、配色与画风完全一致,只回溯时间,不改设定。",
  },
]

const MODES = [
  { value: "t2v", label: "文生视频", description: "仅提示词,不用参考图", icon: Type },
  { value: "ref", label: "全能参考", description: "参考图锁形象 / 场景", icon: ImagePlay },
  { value: "g2v", label: "图生视频", description: "单图作画面基底", icon: Film, disabled: true },
  { value: "i2v", label: "首尾帧", description: "参考图作首帧 / 尾帧", icon: Maximize2 },
  { value: "pic", label: "图片参考", description: "多图弱参考", icon: ImageIcon, disabled: true },
]
/// composer 顶部 chips(对齐 LibTV;均为独立能力,先占位)
const COMPOSER_CHIPS: { icon: Icon; label: string }[] = [
  { icon: Plus, label: "参考" },
  { icon: MapPin, label: "标记" },
  { icon: Sparkles, label: "特效" },
  { icon: Shield, label: "角色库" },
  { icon: Camera, label: "运镜" },
]

const CONFIG: Record<
  MediaKind,
  { label: string; accept: string; headIcon: Icon; tools: { icon: Icon; label: string }[] }
> = {
  image: {
    label: "图片",
    accept: "image/*",
    headIcon: ImageIcon,
    tools: [
      { icon: UserRound, label: "人像质感" },
      { icon: Maximize2, label: "全景" },
      { icon: Rotate3d, label: "多角度" },
      { icon: Sun, label: "打光" },
      { icon: Grid3x3, label: "九宫格" },
      { icon: Expand, label: "扩图" },
      { icon: LayoutGrid, label: "宫格切分" },
    ],
  },
  video: {
    label: "视频",
    accept: "video/*",
    headIcon: Video,
    tools: [
      { icon: Scissors, label: "剪辑" },
      { icon: Crop, label: "裁剪" },
      { icon: Sparkles, label: "高清" },
      { icon: ScanLine, label: "解析" },
      { icon: Eraser, label: "去字幕" },
      { icon: AudioLines, label: "音频分离" },
      { icon: Wand2, label: "画面编辑" },
    ],
  },
  audio: {
    label: "音频",
    accept: "audio/*",
    headIcon: Music,
    tools: [
      { icon: Scissors, label: "剪辑" },
      { icon: AudioLines, label: "降噪" },
      { icon: FileText, label: "转文字" },
      { icon: Gauge, label: "变速" },
    ],
  },
}

function MediaNode({ id, data, selected, kind }: NodeProps & { kind: MediaKind }) {
  const toast = useToast()
  const { updateNodeData, addNodes, addEdges, getNode, setNodes, setEdges } = useReactFlow()
  const { projectId } = useCanvas()
  const d = (data ?? {}) as MediaData
  const cfg = CONFIG[kind]
  const fileRef = useRef<HTMLInputElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false) // 上传
  const [localGen, setLocalGen] = useState(false) // 独立节点生成
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null) // 右键菜单
  const [preview, setPreview] = useState(false) // 预览 lightbox
  const [annotate, setAnnotate] = useState(false) // 标注编辑
  const [evolveOpen, setEvolveOpen] = useState(false) // 画面推演下拉
  // 标题本地缓冲:本组件订阅多路数据(连线/共享缓存),重渲频繁,直写 node.data 会打断
  // 输入法组合(表现为只留最后一个字)。失焦才提交;外部改动时渲染期同步(React 官方模式)。
  const [titleDraft, setTitleDraft] = useState(((data ?? {}) as MediaData).title ?? "")
  const [prevTitle, setPrevTitle] = useState(((data ?? {}) as MediaData).title ?? "")
  const extTitle = ((data ?? {}) as MediaData).title ?? ""
  if (extTitle !== prevTitle) {
    // 外部改了标题(如撤销/协同)→ 渲染期同步进草稿(React 官方“渲染期调整状态”模式)
    setPrevTitle(extTitle)
    setTitleDraft(extTitle)
  }
  const [err, setErr] = useState<string | null>(null)
  const HeadIcon = cfg.headIcon
  // 生成节点(带 composer):图片/视频,且不是右键上传的展示节点
  const isGen = kind !== "audio" && !d.uploaded

  // ── 绑定解析:资产图 / 分镜图 / 分镜视频 → 数据源 = Storyboard 记录 ──
  const bound = isGen && !!d.scriptNodeId && (!!d.assetId || !!d.shotId)
  const { record, busy: storeBusy } = useStoryboard(projectId, bound ? d.scriptNodeId : undefined)
  const asset = bound && d.assetId ? record?.assets.find((a) => a.id === d.assetId) : undefined
  const shot = bound && d.shotId ? record?.shots.find((s) => s.id === d.shotId) : undefined
  const busyKey = asset ? `asset:${d.assetId}` : shot ? `${kind === "image" ? "frame" : "video"}:${d.shotId}` : ""
  const genBusy = bound ? storeBusy.has(busyKey) : localGen

  const url = bound ? (asset ? asset.imageUrl : kind === "image" ? shot?.frameUrl : shot?.videoUrl) : d.url
  const promptVal = bound
    ? (asset ? (asset.imagePrompt ?? "") : (kind === "image" ? shot?.imagePrompt : shot?.videoPrompt) ?? "")
    : (d.prompt ?? "")
  const title =
    d.title ||
    (asset
      ? asset.name
      : shot
        ? `${kind === "image" ? "分镜图" : "分镜视频"}-#${shot.id}`
        : d.uploaded
          ? d.filename || `${cfg.label}`
          : isGen
            ? `AI 生${cfg.label}`
            : `未命名${cfg.label}`)
  const assetNames = bound ? (record?.assets ?? []).map((a) => a.name) : []

  // 输入 = 连线(独立节点):图片节点 → 参考图;文本节点 → 提示词兜底
  const connections = useNodeConnections({ handleType: "target", id })
  const sources = useNodesData(connections.map((c) => c.source))
  const connRefs = sources
    .filter((s) => s?.type === "image")
    .map((s) => {
      const dd = (s?.data ?? {}) as MediaData
      return dd.url ? { url: dd.url, name: dd.title || dd.filename || "图片" } : null
    })
    .filter((x): x is { url: string; name: string } => !!x)
  // 参考图 = 固化的 seedUrl(画面推演/图生图源图,绑定源也能用)+ 连线来的图片,去重
  const edgeRefs = (() => {
    const seed = d.seedUrl ? [{ url: d.seedUrl, name: d.seedName ?? "源图" }] : []
    const seen = new Set<string>()
    return [...seed, ...connRefs].filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
  })()
  const inputText = sources
    .filter((s) => s?.type === "text")
    .map((s) => (((s?.data as { content?: string } | undefined)?.content) ?? "").replace(/<[^>]+>/g, " ").trim())
    .filter(Boolean)
    .join("\n")

  // 绑定分镜/分镜图:资产图锚定(提示词引用到的资产,生成时按序作参考图)
  const anchorRefs = bound && shot && record ? collectAssetRefs(promptVal, record.assets) : []

  // 视频/图片参数(存 node.data)
  const mode = d.mode ?? "ref"
  const videoModels = videoModelOptions(mode === "i2v" ? "i2v" : "ref")
  const videoModel = videoModels.some((m) => m.value === d.model) ? d.model : videoModels[0]?.value
  const [minDur, maxDur] = videoDurationRange(videoModel)
  const duration = Math.min(maxDur, Math.max(minDur, d.duration ?? (shot?.duration ?? 8)))
  const imageModel = d.model && IMAGE_MODELS.some((m) => m.value === d.model) ? d.model : IMAGE_MODELS[0]?.value

  async function onFile(f?: File | null) {
    if (!f) return
    setBusy(true)
    setErr(null)
    try {
      const r = await uploadMedia(projectId, f)
      if (bound && asset && d.scriptNodeId && d.assetId) {
        patchAssetData(d.scriptNodeId, d.assetId, { imageUrl: r.url })
      } else if (bound && shot && d.scriptNodeId && d.shotId) {
        patchShotPrompt(d.scriptNodeId, d.shotId, kind === "image" ? { frameUrl: r.url } : { videoUrl: r.url })
      } else {
        updateNodeData(id, { url: r.url, mediaType: r.mediaType, filename: r.filename })
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "上传失败")
    } finally {
      setBusy(false)
    }
  }

  function setPrompt(v: string) {
    if (bound && asset && d.scriptNodeId && d.assetId) patchAssetData(d.scriptNodeId, d.assetId, { imagePrompt: v })
    else if (bound && shot && d.scriptNodeId && d.shotId)
      patchShotPrompt(d.scriptNodeId, d.shotId, kind === "image" ? { imagePrompt: v } : { videoPrompt: v })
    else updateNodeData(id, { prompt: v })
  }


  async function generate() {
    if (genBusy) return
    setErr(null)
    try {
      if (bound && d.scriptNodeId) {
        // 绑定实体:走 storyboard 可持久生成(服务端写回记录,离开不丢)
        if (asset && d.assetId) {
          await generateAssetMedia(d.scriptNodeId, d.assetId, { model: imageModel })
        } else if (shot && d.shotId) {
          await generateShotMedia(
            d.scriptNodeId,
            kind === "image" ? "frame" : "video",
            d.shotId,
            kind === "image"
              ? { model: imageModel, size: d.aspectRatio ?? "16:9", resolution: d.resolution ?? "2K" }
              : {
                  model: videoModel,
                  durationSec: duration,
                  aspectRatio: d.aspectRatio ?? "16:9",
                  quality: d.quality ?? "720p",
                  generateAudio: d.audio ?? true,
                },
          )
        }
        return
      }
      // 独立节点:通用生成。提示词里的 @节点名 按出现顺序锚定参考图,
      // 生成时按所选模型解析成对应引用语法(Seedance @图片N / Kling <<<image_N>>>)。
      const rawPrompt = (promptVal || inputText).trim()
      if (!rawPrompt) return
      setLocalGen(true)
      // 文生视频模式:不带参考图、提示词原样;其余模式按 @名字 锚定
      const useRefs = !(kind === "video" && mode === "t2v")
      const pseudo = edgeRefs.map((r, i) => ({ id: `e${i}`, kind: "prop" as const, name: r.name, imageUrl: r.url }))
      const refs = useRefs ? collectAssetRefs(rawPrompt, pseudo) : []
      const model = kind === "image" ? imageModel : videoModel
      const prompt = useRefs ? anchorPrompt(rawPrompt, refs, kind === "video" ? model : undefined) : rawPrompt
      // 被引用的按出现顺序排前(与 token 序号一致),未被点名的参考图追加在后
      const mentioned = new Set(refUrls(refs))
      const imageUrls = useRefs
        ? [...refUrls(refs), ...edgeRefs.map((r) => r.url).filter((u) => !mentioned.has(u))]
        : []
      const res = await fetch(`/api/projects/${projectId}/generate/${kind === "image" ? "image" : "video"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "image"
            ? { prompt, model, imageUrls, size: d.aspectRatio ?? "16:9", resolution: d.resolution ?? "2K" }
            : {
                prompt,
                model,
                imageUrls,
                durationSec: duration,
                aspectRatio: d.aspectRatio ?? "16:9",
                quality: d.quality ?? "720p",
                generateAudio: d.audio ?? true,
              },
        ),
      })
      const j = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
      if (!res.ok || !j?.url) throw new Error(j?.error || "生成失败")
      updateNodeData(id, { url: j.url, mediaType: kind === "image" ? "image/png" : "video/mp4" })
    } catch (e) {
      const message = e instanceof Error ? e.message : "生成失败"
      setErr(message)
      // 节点可能在视口外/被折叠,内联那行字看不见——再喊一声,没配密钥的给条去处
      toast(
        message,
        "error",
        message.includes("密钥")
          ? { action: { href: "/settings", label: "去「设置 → AI 服务」填写 →" } }
          : undefined,
      )
    } finally {
      setLocalGen(false)
    }
  }

  const canSend = bound ? !!promptVal.trim() : !!(promptVal || inputText).trim()

  // 保存到我的资产:媒体已在 OSS,落一条资产记录(幂等)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "done">("idle")
  async function saveToAssets() {
    if (!url || saveState === "saving") return
    setSaveState("saving")
    try {
      const res = await fetch(`/api/projects/${projectId}/assets/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, kind, mimeType: d.mediaType }),
      })
      if (!res.ok) throw new Error()
      setSaveState("done")
      toast("已保存到资产库")
      setTimeout(() => setSaveState("idle"), 1500)
    } catch {
      setErr("保存失败")
      toast("保存到资产库失败,请重试", "error")
      setSaveState("idle")
    }
    setMenu(null)
  }

  // 创建副本:在右下偏移处复制一个同类型节点(去掉绑定,作为独立节点)
  function duplicate() {
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    addNodes({
      id: uid(),
      type: kind,
      position: { x: pos.x + 40, y: pos.y + 40 },
      data: { ...d, scriptNodeId: undefined, assetId: undefined, shotId: undefined },
    })
    setMenu(null)
  }

  function removeNode() {
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id))
    setNodes((nds) => nds.filter((n) => n.id !== id))
  }

  // 下载:fetch → blob 触发下载;跨域失败则新窗口打开
  async function download() {
    if (!url) return
    const ext = kind === "video" ? "mp4" : kind === "audio" ? "mp3" : "png"
    const name = `${(title || cfg.label).replace(/[/\\?%*:|"<>]/g, "_")}.${ext}`
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      URL.revokeObjectURL(a.href)
    } catch {
      window.open(url, "_blank")
    }
  }

  // 标注保存:合成后的 PNG 走上传落库(复用 onFile:自动处理 绑定/独立)
  async function saveAnnotation(blob: Blob) {
    await onFile(new File([blob], "annotated.png", { type: "image/png" }))
  }

  // 画面推演:以本图为源,右侧拉出一个图生图节点(源图作参考 + 预设推演提示词),连线
  function spawnEvolve(preset: (typeof EVOLVE_PRESETS)[number]) {
    if (!url) return
    setMenu(null)
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const newId = uid()
    addNodes({
      id: newId,
      type: "image",
      position: { x: pos.x + (kind === "video" ? 380 : 320) + 140, y: pos.y },
      data: {
        title: preset.label,
        prompt: preset.prompt,
        seedUrl: url, // 固化源图作参考(绑定源也适用)
        seedName: title,
        aspectRatio: d.aspectRatio ?? "16:9",
        resolution: d.resolution ?? "2K",
      },
    })
    addEdges({ id: `e-${id}-${newId}`, source: id, target: newId, type: "flow", zIndex: -1 })
  }

  return (
    // 外层容器不裁剪:端点圆球露在节点外;工具栏/composer 定位在这一层
    <div
      className={cn("relative", kind === "video" ? "w-[380px]" : "w-80")}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {/* 顶部功能栏(有媒体时):占位工具组 + 分隔 + 标注/预览/下载 */}
      {selected && url && (
        <NodeToolbar position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            {cfg.tools.map((t) => (
              <button
                key={t.label}
                disabled
                title={`${t.label}(即将开放)`}
                className="flex h-7 cursor-not-allowed items-center gap-1 rounded-md px-2 text-xs text-muted-foreground/60"
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
            {/* 画面推演(仅图片):图生图,基于物理逻辑推进/回溯时间 */}
            {kind === "image" && (
              <div className="relative">
                <button
                  onClick={() => setEvolveOpen((o) => !o)}
                  className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink transition-colors hover:bg-accent"
                  title="画面推演"
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  画面推演
                  <ChevronDown className="h-3 w-3" />
                </button>
                {evolveOpen && (
                  <>
                    <div className="fixed inset-0 z-[70]" onClick={() => setEvolveOpen(false)} />
                    <div className="absolute left-0 top-full z-[71] mt-1 w-44 rounded-xl border border-border bg-card p-1 shadow-xl">
                      {EVOLVE_PRESETS.map((p) => (
                        <button
                          key={p.key}
                          onClick={() => {
                            setEvolveOpen(false)
                            spawnEvolve(p)
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink transition-colors hover:bg-accent"
                        >
                          <Clapperboard className="h-3.5 w-3.5 text-muted-foreground" />
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <span className="mx-1 h-5 w-px bg-border" />
            {kind === "image" && (
              <button
                onClick={() => setAnnotate(true)}
                title="标注"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <PencilLine className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => void download()}
              title="下载"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              onClick={() => setPreview(true)}
              title="预览"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </NodeToolbar>
      )}

      {/* 标题:浮在卡片上方(LibTV 式);本地缓冲输入,失焦提交 */}
      <div className="mb-1 flex items-center gap-1.5 px-1">
        <HeadIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => titleDraft !== (d.title ?? "") && updateNodeData(id, { title: titleDraft })}
          onPointerDown={(e) => e.stopPropagation()}
          placeholder={title}
          className="nodrag nopan w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground"
        />
      </div>

      {/* 媒体卡片:纯媒体 */}
      <div
        className={cn(
          "group/card relative w-full cursor-grab overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        {genBusy ? (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-vermilion" />
            <span className="text-xs">生成中…{kind === "video" ? "(视频较慢)" : ""}</span>
          </div>
        ) : url ? (
          kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={title} draggable={false} className="w-full object-contain" />
          ) : kind === "video" ? (
            <video src={url} controls className="nodrag nowheel w-full" />
          ) : (
            <div className="p-2">
              <audio src={url} controls className="nodrag w-full" />
            </div>
          )
        ) : isGen ? (
          // 图片/视频节点 = 纯 AI 生成,无上传:空态给骨架提示(接图片输入 + 写提示词生成)
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background text-muted-foreground/60">
            <HeadIcon className="h-5 w-5" />
            <span className="w-2/5 space-y-1">
              <span className="block h-1.5 w-2/3 rounded bg-muted" />
              <span className="block h-1.5 w-full rounded bg-muted" />
            </span>
            <span className="text-xs">选中节点,在下方输入提示词生成</span>
          </div>
        ) : (
          // 音频节点:上传(非生成)
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="nodrag flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background text-muted-foreground transition-colors hover:text-ink disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            <span className="text-xs">{busy ? "上传中…" : `点击上传${cfg.label}`}</span>
          </button>
        )}
        {err && <p className="px-2 py-1.5 text-xs text-destructive">{err}</p>}
      </div>

      {/* composer:选中时浮在卡片下方(LibTV 式) */}
      {isGen && (
        <NodeToolbar isVisible={selected} position={Position.Bottom} offset={12}>
          <div className="nodrag nowheel nopan w-[460px] rounded-2xl border border-border bg-card p-3 shadow-xl">
            {/* chips 行(占位) */}
            <div className="mb-2 flex items-center gap-1">
              {COMPOSER_CHIPS.map((c) => (
                <button
                  key={c.label}
                  disabled
                  title={`${c.label}(即将开放)`}
                  className="flex h-6 cursor-not-allowed items-center gap-1 rounded-full border border-border px-2 text-[11px] text-muted-foreground/60"
                >
                  <c.icon className="h-3 w-3" />
                  {c.label}
                </button>
              ))}
            </div>

            {/* 参考图:绑定 → 资产图锚定;独立 → 连线进来的图片节点 */}
            {(anchorRefs.length > 0 || edgeRefs.length > 0) && (
              <div className="mb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(anchorRefs.length > 0
                    ? anchorRefs.map((r) => ({ url: r.asset.imageUrl!, name: r.asset.name }))
                    : edgeRefs
                  ).map((r, i) => (
                    <span
                      key={`${r.url}-${i}`}
                      title={`${r.name} —— 拖进提示词插入 @${r.name}`}
                      draggable
                      // 拦住 pointer/mouse 事件:不给 React Flow 触发画布平移,让 HTML5 拖拽接管
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        // 拖进下方输入区 → 插入 @名字(语义引用,高亮);生成时按模型解析成 @图片N 等语法
                        e.dataTransfer.setData("text/plain", `@${r.name}`)
                        e.dataTransfer.effectAllowed = "copy"
                      }}
                      className="nodrag nopan relative h-10 w-10 cursor-grab overflow-hidden rounded-lg border border-border transition-transform hover:scale-105 active:cursor-grabbing"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.url} alt={r.name} draggable={false} className="h-full w-full object-cover" />
                      <span className="absolute left-0 top-0 flex h-3.5 w-3.5 items-center justify-center rounded-br-md bg-foreground/60 text-[8px] font-medium text-paper">
                        {i + 1}
                      </span>
                    </span>
                  ))}
                </div>
                {anchorRefs.length > 0 && (
                  <div className="mt-1.5 space-y-0.5">
                    <p className="text-[11px] text-muted-foreground">资产图锚定:</p>
                    {anchorRefs.map((r) => (
                      <p key={r.asset.id} className="text-[11px] text-ink">
                        {r.asset.kind === "character" ? "角色" : r.asset.kind === "scene" ? "场景" : "道具"}{" "}
                        <span className="text-vermilion">{r.asset.name}</span> 的参考图是{" "}
                        <span className="rounded bg-accent px-1 font-medium">图片{r.slot}</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 提示词(绑定时资产名高亮 + 自动保存) */}
            <HighlightArea
              taRef={promptRef}
              value={promptVal}
              names={bound ? assetNames : edgeRefs.map((r) => r.name)}
              onChange={setPrompt}
              rows={kind === "video" ? 6 : 3}
              maxHeight={224}
              placeholder={
                bound
                  ? "提示词(自动保存;来自阶段3 合成,可改)"
                  : inputText
                    ? "已接入文本作提示词,可在此补充/覆盖"
                    : `描述要生成的${cfg.label},参考图可用 @名字 引用…`
              }
              className="rounded-lg border border-border bg-background focus-within:border-foreground"
            />

            {/* 参数条 + 发送 */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {kind === "video" ? (
                <>
                  <RichDropdown
                    value={videoModel}
                    options={videoModels.map((m) => ({ ...m, icon: Video }))}
                    onChange={(v) => updateNodeData(id, { model: v })}
                  />
                  {!bound && (
                    <RichDropdown
                      value={mode}
                      options={MODES}
                      header="视频生成模式"
                      onChange={(v) => updateNodeData(id, { mode: v, model: undefined })}
                    />
                  )}
                  <Dropdown size="xs" value={d.aspectRatio ?? "16:9"} options={ASPECTS} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                  <Dropdown size="xs" value={d.quality ?? "720p"} options={QUALITIES} onChange={(v) => updateNodeData(id, { quality: v })} />
                  <span className="flex items-center gap-0.5 rounded-lg border border-border bg-background px-1.5 py-1 text-[11px] text-muted-foreground">
                    <input
                      type="number"
                      min={minDur}
                      max={maxDur}
                      value={duration}
                      onChange={(e) =>
                        updateNodeData(id, {
                          duration: Math.min(maxDur, Math.max(minDur, Math.round(Number(e.target.value) || minDur))),
                        })
                      }
                      className="w-7 bg-transparent text-center outline-none"
                    />
                    s
                  </span>
                  <button
                    onClick={() => updateNodeData(id, { audio: !(d.audio ?? true) })}
                    title={(d.audio ?? true) ? "生成音频:开" : "生成音频:关"}
                    className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-lg border border-border bg-background transition-colors",
                      (d.audio ?? true) ? "text-ink" : "text-muted-foreground/50",
                    )}
                  >
                    {(d.audio ?? true) ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                  </button>
                </>
              ) : (
                <>
                  <Dropdown size="xs" value={imageModel} options={IMAGE_MODELS} onChange={(v) => updateNodeData(id, { model: v })} />
                  <Dropdown size="xs" value={d.aspectRatio ?? "16:9"} options={ASPECTS} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                  <Dropdown size="xs" value={d.resolution ?? "2K"} options={IMAGE_RESOLUTIONS} onChange={(v) => updateNodeData(id, { resolution: v })} />
                </>
              )}
              {/* 右侧:扩写 / 翻译 / 设置(占位,后续接)+ 发送 */}
              <span className="ml-auto flex items-center gap-1">
                {(
                  [
                    { icon: PencilLine, label: "提示词扩写" },
                    { icon: Languages, label: "翻译" },
                    { icon: Settings2, label: "设置" },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.label}
                    disabled
                    title={`${b.label}(即将开放)`}
                    className="flex h-6 w-6 cursor-not-allowed items-center justify-center rounded-lg text-muted-foreground/40"
                  >
                    <b.icon className="h-3.5 w-3.5" />
                  </button>
                ))}
                <button
                  onClick={() => void generate()}
                  disabled={genBusy || !canSend}
                  title={url ? `重新生成${cfg.label}` : `生成${cfg.label}`}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
                >
                  {genBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                </button>
              </span>
            </div>
          </div>
        </NodeToolbar>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={cfg.accept}
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />

      {/* 右键菜单 */}
      {menu &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[80]" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null) }} />
            <div
              className="fixed z-[81] min-w-44 rounded-xl border border-border bg-card p-1 shadow-xl"
              style={{ left: menu.x, top: menu.y }}
            >
              <button
                onClick={() => void saveToAssets()}
                disabled={!url || saveState === "saving"}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent disabled:opacity-40"
              >
                {saveState === "saving" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : saveState === "done" ? (
                  <Check className="h-4 w-4 text-sage" />
                ) : (
                  <Bookmark className="h-4 w-4" />
                )}
                {saveState === "done" ? "已保存到资产" : "保存到我的资产"}
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                onClick={duplicate}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
              >
                <Copy className="h-4 w-4" />
                创建副本
              </button>
              <button
                onClick={() => {
                  setMenu(null)
                  removeNode()
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 className="h-4 w-4" />
                删除
              </button>
            </div>
          </>,
          document.body,
        )}

      {/* 预览 / 标注 */}
      {preview && url && kind !== "audio" && (
        <MediaLightbox url={url} kind={kind} alt={title} onClose={() => setPreview(false)} />
      )}
      {annotate && url && kind === "image" && (
        <ImageAnnotator url={url} onClose={() => setAnnotate(false)} onSave={saveAnnotation} />
      )}

      <NodePorts />
    </div>
  )
}

export const ImageNode = memo(function ImageNode(props: NodeProps) {
  return <MediaNode {...props} kind="image" />
})
export const VideoNode = memo(function VideoNode(props: NodeProps) {
  return <MediaNode {...props} kind="video" />
})
export const AudioNode = memo(function AudioNode(props: NodeProps) {
  return <MediaNode {...props} kind="audio" />
})
