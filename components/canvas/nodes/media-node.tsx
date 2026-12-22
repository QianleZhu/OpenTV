"use client"

import { askAction } from "@/components/ui/action-dialog"
import { CharacterLooks, ShotLooks } from "./character-looks"
import { ComposeVideo } from "./compose-video"

// 统一媒体节点:图片(AI 生图/上传)/ 视频(AI 生视频/上传)/ 音频(上传)。
// 「分镜视频就是视频节点、资产图/分镜图就是图片节点」——同一组件,按 data 里的绑定决定数据源:
//   · 绑定 assetId              → 资产设定图(读写 Storyboard 记录,生成走 /storyboard/asset-image)
//   · 绑定 shotId(图片节点)   → 分镜图(shot.imagePrompt / frameUrl,走 /storyboard/frame)
//   · 绑定 shotId(视频节点)   → 分镜视频(shot.videoPrompt / videoUrl,走 /storyboard/video)
//   · 无绑定                    → 独立生成节点(由画布任务队列受理)
// 样式对齐 LibTV:标题浮在卡片上方、卡片=纯媒体;选中时下方浮出 composer
// (chips 占位 + 参考图/资产图锚定 + 提示词(资产名高亮)+ 参数条 + 发送)。

import { MediaPreview, PreviewImage } from "./media-preview"
import { memo, useMemo, useRef, useState, type ComponentType } from "react"
import { createPortal } from "react-dom"
import { NodeToolbar, Position, useNodesData, type NodeProps } from "@xyflow/react"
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
  ScanText,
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
  X,
} from "lucide-react"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { uid } from "@/lib/uid"
import {
  imageResolutions,
  modelOptions,
  resolveImageResolution,
  resolveImageSelection,
  resolveVideoAspectRatio,
  resolveVideoQuality,
  resolveVideoSelection,
  videoAspectRatios,
  videoReferenceLimits,
  videoNeedsReference,
  videoNeedsVideoRef,
  videoDurationRange,
  videoModelOptions,
  videoQualities,
  videoSupportsAudio,
} from "@/lib/ai/model-registry"
import { resolveLooks } from "@/lib/script/looks"
import { anchorPrompt, collectAssetRefs, handwrittenRefTokens, refUrls, withAudioAnchor } from "@/lib/script/refs"
import {
  buildPresetPrompt,
  defaultPresetParams,
  findNodePreset,
  nearestAspect,
  presetsForSource,
  resolvePresetParams,
  visiblePresetParams,
  type NodePreset,
} from "@/lib/canvas/node-presets"
import { useCanvasStore, uploadMedia } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { isTextSource } from "./text-source"
import { Dropdown, RichDropdown } from "./dropdown"
import { HighlightArea } from "./highlight-area"
import { MediaLightbox } from "./media-lightbox"
import { ImageAnnotator } from "./image-annotator"
import {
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
  // 已有原图尺寸用于预留空间，缩略图的像素尺寸只在衍生时换算比例。
  // 抽帧宫格常是 1080×1920 竖图,不记就会回落 16:9 把画面压扁
  imgW?: number
  imgH?: number
  // 内置提示词预设(角色三视图 / 画面推演…):提示词不落在 prompt 里,生成时按 params 现场合成,
  // 所以改参数不用重写提示词、老节点也能跟着预设的措辞一起进化。prompt 此时是「额外补充」。
  presetKey?: string
  presetParams?: Record<string, string>
  // 抽帧宫格节点:源视频(它的源不是图片,不能塞 seedUrl——那是参考图通道)+ 拼格结果
  sourceVideoUrl?: string
  grid?: {
    mode?: "interval" | "smart"
    cols: number
    rows: number
    /// 宫格图的像素尺寸:下游「换模特」重绘要靠它推出画幅(竖图不能被压成 16:9)
    width?: number
    height?: number
    count: number
    /// 智能选帧要求的帧数(实际 count 可能更少:画面变化不大时不硬凑)
    requestedCount?: number
    intervalSec?: number
    truncated?: boolean
    trimmed?: boolean
  }
  // 预设/图生图:固化的源参考图(不依赖连线读取,绑定源图也能用)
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
/// 视频生成模式(对齐 LibTV;灰显的是占位,后续接)
const MODES = [
  { value: "t2v", label: "文生视频", description: "仅提示词,不用参考图", icon: Type },
  { value: "ref", label: "全能参考", description: "参考图锁形象 / 场景", icon: ImagePlay },
  { value: "g2v", label: "图生视频", description: "单图作画面基底", icon: Film, disabled: true },
  // 首尾帧:唯一支持它的 seedance-2.0-image-to-video 已下掉,没有可选模型了。
  // 不禁掉的话这是个能点开的空下拉 —— 将来接了别的 i2v 模型再放开
  { value: "i2v", label: "首尾帧", description: "参考图作首帧 / 尾帧", icon: Maximize2, disabled: true },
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

/// 工具栏按钮的真实动作。没有 action 的条目是占位(灰显「即将开放」),
/// 做好一个功能 = 给对应的那条加上 action,**不要在旁边另起一个按钮**——
/// 占位列表就是这个节点该有哪些能力的清单,新按钮会让同一个能力出现两次。
type ToolAction = "presets" | "extractAudio" | "videoScript"

const CONFIG: Record<
  MediaKind,
  { label: string; accept: string; headIcon: Icon; tools: { icon: Icon; label: string; action?: ToolAction }[] }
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
      // 「九宫格」就是 LibTV 放角色三视图 / 设定图 / 画面推演的那个菜单(见产品参考图)
      { icon: Grid3x3, label: "九宫格", action: "presets" },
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
      { icon: LayoutGrid, label: "抽帧", action: "presets" },
      { icon: ScanText, label: "拆解脚本", action: "videoScript" },
      { icon: Eraser, label: "去字幕" },
      { icon: AudioLines, label: "音频分离", action: "extractAudio" },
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

// 位置和拖动状态由外层 React Flow 处理，内容只依赖业务属性。
const MediaNode = memo(function MediaNode({ id, data, selected, kind }: Pick<NodeProps, "id" | "data" | "selected"> & { kind: MediaKind }) {
  const toast = useToast()
  const { updateNodeData, insertGraph, getNode, getNodes, removeNode: deleteNode } = useCanvasStore(s => s.graph)
  const projectId = useCanvasStore(s => s.projectId)
  const d = (data ?? {}) as MediaData
  const cfg = CONFIG[kind]
  const imageRef = useRef<HTMLImageElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false) // 上传
  const [localGen, setLocalGen] = useState(false) // 独立节点生成
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null) // 右键菜单
  const [preview, setPreview] = useState(false) // 预览 lightbox
  const [annotate, setAnnotate] = useState(false) // 标注编辑
  const [audioBusy, setAudioBusy] = useState(false) // 提取音频
  const [presetMenuOpen, setPresetMenuOpen] = useState(false) // 工具栏「衍生」下拉
  const [presetParamsOpen, setPresetParamsOpen] = useState(false) // composer 预设标签的参数弹层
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
  const task = useCanvasStore(s => s.tasks[id])
  const nodeCandidates = useCanvasStore(s => s.candidates[id])
  const controlMedia = useCanvasStore(s => s.controlMedia)
  const submitMedia = useCanvasStore(s => s.submitMedia)
  const [candidatesOpen, setCandidatesOpen] = useState(false)
  const genBusy = (bound && storeBusy.has(busyKey)) || localGen || (task && ["queued", "running", "retrying"].includes(task.status))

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
  // 只有边变化时才重新找输入，平移、缩放和拖动都复用来源列表。
  const edges = useCanvasStore(s => s.edges)
  const sourceIds = useMemo(() => edges.filter(e => e.target === id).map(e => e.source), [edges, id])
  const sources = useNodesData(sourceIds)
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
  // 参考视频沿画布连线传给所选模型，用来引导运镜和动作。
  const videoRefs = sources
    .filter((s) => s?.type === "video")
    .map((s) => {
      const dd = (s?.data ?? {}) as MediaData
      return dd.url ? { url: dd.url, name: dd.title || dd.filename || "视频" } : null
    })
    .filter((x): x is { url: string; name: string } => !!x)
  // 参考音频:连线进来的音频节点(生视频时作 audio_urls 下发,提示词里用 @音频N 点名用途)
  const audioRefs = sources
    .filter((s) => s?.type === "audio")
    .map((s) => {
      const dd = (s?.data ?? {}) as MediaData
      return dd.url ? { url: dd.url, name: dd.title || dd.filename || "音频" } : null
    })
    .filter((x): x is { url: string; name: string } => !!x)
  const inputText = sources
    .filter((s) => isTextSource(s?.type))
    .map((s) => (((s?.data as { content?: string } | undefined)?.content) ?? "").replace(/<[^>]+>/g, " ").trim())
    .filter(Boolean)
    .join("\n")

  // 绑定分镜/分镜图:资产图锚定(提示词引用到的资产,生成时按序作参考图)
  const lookResolution = bound && shot && record ? resolveLooks(shot, record.assets, promptVal) : null
  const anchorRefs = lookResolution?.refs ?? []
  const missingLooks = lookResolution?.missing ?? []

  // 内置预设(仅独立图片节点——预设的产物统一是图片):提示词由预设 + 参数现场合成,
  // 输入框留给「额外补充」。老画布里的画面推演节点存的是字面提示词、没有 presetKey——
  // 那些走原来的自由提示词路径,不受影响。
  const preset = !bound && kind === "image" ? findNodePreset(d.presetKey) : undefined
  const genPreset = preset?.action === "generate" ? preset : undefined
  const presetPrompt = genPreset ? buildPresetPrompt(genPreset, d.presetParams) : ""
  // 不吃提示词的预设(抽帧宫格):composer 只留「标签 + 参数 + 生成」。
  // 模型/画幅/画质对它全无意义(不调模型,出图尺寸由源视频比例算),提示词框更是摆着骗人
  // ——生成分支根本不读它。留着这些控件等于告诉用户「这里能调」,而调了没反应。
  const promptless = !!preset && preset.action !== "generate"
  // 参考图槽位(多图预设):按 image_urls 的实际顺序把「图N ← 哪张图」摊开给用户看。
  // 顺序与生成时一致——edgeRefs 就是 [源图, ...连线图],所以下标 +1 就是提示词里的图N。
  const presetSlots = (genPreset?.refSlots ?? []).map((slot, i) => ({
    ...slot,
    index: i + 1,
    filled: edgeRefs[i],
  }))
  const missingSlot = presetSlots.find((s) => !s.filled)

  // 缺料就不给发,免得白等一次失败:生图型缺参考图 / 抽帧型缺源视频
  const presetMissingInput = genPreset
    ? genPreset.refSlots
      ? !!missingSlot
      : genPreset.requiresRef && edgeRefs.length === 0
    : preset?.action === "framesGrid"
      ? !d.sourceVideoUrl
      : false

  // 视频/图片参数(存 node.data)
  const mode = d.mode ?? "ref"
  const videoModels = videoModelOptions(mode === "i2v" ? "i2v" : "ref")
  const selectedVideo = resolveVideoSelection(d.model, d.quality)
  const videoModel = videoModels.some((m) => m.value === selectedVideo) ? selectedVideo : videoModels[0]?.value
  const referenceLimits = videoReferenceLimits(videoModel)
  const [minDur, maxDur] = videoDurationRange(videoModel)
  // 参数跟着模型走:摆一个这个模型不认的档位、或一个按了没用的开关,就是在骗用户
  const qualityOptions = videoQualities(videoModel).map((v) => ({ value: v, label: v }))
  const quality = resolveVideoQuality(videoModel, d.quality)
  const audioSupported = videoSupportsAudio(videoModel)
  // 手写了 @imageN 之类的模型侧 token → 引用会静默失效。**必须说出来**:
  // 那些 token 是系统从 @资产名 转出来的产物,不是输入;手写的话解析器一个引用都找不到
  const badTokens = handwrittenRefTokens(promptVal)
  const aspectOptions = videoAspectRatios(videoModel).map((v) => ({ value: v, label: v }))
  const aspectRatio = resolveVideoAspectRatio(videoModel, d.aspectRatio)
  // Mini 需要至少一张图或一段视频；其他路由可单独用音频引导。
  const needsVideo = kind === "video" && mode !== "t2v" && videoNeedsVideoRef(videoModel)
  // 提示里带上模型名:让用户知道这是**这个模型**的要求,换个模型可能就不需要,
  // 而不是以为功能坏了
  const videoLabel = videoModelOptions("ref").find((o) => o.value === videoModel)?.label ?? "这个模型"
  // 绑定分镜的参考图口径是 anchorRefs(提示词 @资产名 → 服务端按序下发),不是 edgeRefs:
  // 连进来的资产图节点是绑定节点,图存在 Storyboard 记录里、node.data 没有 url,
  // 按 edgeRefs 判会把「资产图锚定齐全」的分镜误报成缺参考图
  const refsMissing =
    kind === "video" &&
    mode !== "t2v" &&
    (needsVideo
      ? videoRefs.length === 0
      : videoNeedsReference(videoModel) && (bound
          ? anchorRefs.length === 0
          : !edgeRefs.length && !videoRefs.length && !(referenceLimits.audioOnly && audioRefs.length)))
  const duration = Math.min(maxDur, Math.max(minDur, d.duration ?? (shot?.duration ?? 8)))
  const imageModel = resolveImageSelection(d.model, d.resolution)
  const resolution = resolveImageResolution(imageModel, d.resolution ?? "2K")
  const resolutionOptions = imageResolutions(imageModel).map((value) => ({ value, label: value }))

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
    if (genBusy || task?.status === "uncertain") return
    setErr(null)
    try {
      if (bound && d.scriptNodeId) {
        // 绑定节点和整组使用同一受理接口，由服务端读取已保存的镜头与造型。
        if (!submitMedia) throw new Error("任务队列尚未就绪")
        setLocalGen(true)
        await submitMedia({ requestId: uid(), nodeId: id, type: "storyboard",
          params: kind === "image" ? { targets: [id], model: imageModel, aspectRatio: d.aspectRatio ?? "16:9", resolution }
            : { targets: [id], model: videoModel, durationSec: duration, aspectRatio, quality,
              ...(audioSupported ? { generateAudio: d.audio ?? true } : {}) },
        })
        return
      }
      // 抽帧宫格:不调模型,走 ffmpeg 抽帧 + sharp 拼格
      if (preset?.action === "framesGrid") {
        if (!d.sourceVideoUrl) return
        const p = resolvePresetParams(preset, d.presetParams)
        setLocalGen(true)
        const res = await fetch(`/api/projects/${projectId}/frames-grid`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoUrl: d.sourceVideoUrl,
            mode: p.mode,
            // 只发当前方式用得上的参数,免得两边对「到底按哪个抽的」理解不一致
            ...(p.mode === "smart"
              ? { count: Number(p.count), dedupe: p.dedupe }
              : { intervalSec: Number(p.interval) }),
            stamp: p.stamp !== "off",
          }),
        })
        const j = (await res.json().catch(() => null)) as
          | {
              url?: string
              mode?: "interval" | "smart"
              cols?: number
              rows?: number
              width?: number
              height?: number
              count?: number
              requestedCount?: number
              intervalSec?: number
              truncated?: boolean
              trimmed?: boolean
              error?: string
            }
          | null
        if (!res.ok || !j?.url) throw new Error(j?.error || "抽帧失败")
        updateNodeData(id, {
          url: j.url,
          mediaType: "image/jpeg",
          grid: {
            mode: j.mode ?? (p.mode as "interval" | "smart"),
            cols: j.cols ?? 0,
            rows: j.rows ?? 0,
            width: j.width,
            height: j.height,
            count: j.count ?? 0,
            requestedCount: j.requestedCount,
            intervalSec: j.intervalSec,
            truncated: j.truncated,
            trimmed: j.trimmed,
          },
        })
        return
      }
      // 独立节点:通用生成。提示词里的 @节点名 按出现顺序锚定参考图,
      // 生成时按所选模型解析引用语法(Seedance @imageN / Wan Image N)。
      // 有预设时:预设提示词在前,输入框里的内容作为额外补充追加在后。
      const rawPrompt = [presetPrompt, (promptVal || inputText).trim()].filter(Boolean).join("\n\n")
      if (!rawPrompt) return
      setLocalGen(true)
      // 文生视频模式:不带参考图、提示词原样;其余模式按 @名字 锚定
      const useRefs = !(kind === "video" && mode === "t2v")
      const pseudo = edgeRefs.map((r, i) => ({ id: `e${i}`, kind: "prop" as const, name: r.name, imageUrl: r.url }))
      const allRefs = useRefs ? collectAssetRefs(rawPrompt, pseudo) : []
      const model = kind === "image" ? imageModel : videoModel
      const maxRefs = kind === "video" ? referenceLimits.images : imageModel === "nano-banana-3" ? 14 : 10
      // 先核对被点名的素材数量，避免编出实际请求里不存在的引用序号。
      if (allRefs.length > maxRefs) {
        setErr(`该模型最多接受 ${maxRefs} 张参考图，请减少提示词中引用的图片`)
        return
      }
      const audioUrls = useRefs ? audioRefs.slice(0, referenceLimits.audio).map((a) => a.url) : []
      const videoUrls = useRefs ? videoRefs.slice(0, referenceLimits.videos).map((v) => v.url) : []
      const anchored = useRefs ? anchorPrompt(rawPrompt, allRefs, kind === "video" ? model : undefined) : rawPrompt
      const prompt = kind === "video" ? withAudioAnchor(anchored, audioUrls.length, model) : anchored
      const mentioned = new Set(refUrls(allRefs))
      const allRefUrls = useRefs
        ? [...refUrls(allRefs), ...edgeRefs.map((r) => r.url).filter((u) => !mentioned.has(u))]
        : []
      const imageUrls = allRefUrls.slice(0, maxRefs)
      if (allRefUrls.length > imageUrls.length) {
        setErr(`这个模型最多接 ${maxRefs} 张参考图，多出来的 ${allRefUrls.length - imageUrls.length} 张没有带上`)
      }
      if (!submitMedia) throw new Error("任务队列尚未就绪")
      await submitMedia({
        requestId: uid(), nodeId: id, type: kind,
        params: kind === "image" ? { prompt, model, imageUrls, size: d.aspectRatio ?? "16:9", resolution }
          : { prompt, model, imageUrls, mode: mode === "t2v" ? "t2v" : "ref", videoUrls, audioUrls,
            durationSec: duration, aspectRatio, quality, ...(audioSupported ? { generateAudio: d.audio ?? true } : {}) },
      })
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

  // 带预设的节点提示词框可以是空的(「点击生成」即可),但缺输入或缺少指定造型图时不给发
  const canSend =
    !refsMissing &&
    missingLooks.length === 0 &&
    (bound
      ? !!promptVal.trim()
      : preset
        ? !presetMissingInput
        : !!(promptVal || inputText).trim())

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
    insertGraph({
      id: uid(),
      type: kind,
      position: { x: pos.x + 40, y: pos.y + 40 },
      data: { ...d, scriptNodeId: undefined, assetId: undefined, shotId: undefined },
    })
    setMenu(null)
  }

  function removeNode() {
    deleteNode(id)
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

  // 提取音频:视频 → 抽出音轨(mp3,前 15s)→ 右侧拉出一个音频节点,连线。
  // 抽取很快(秒级),所以点了就抽,不像生成那样先建节点再等用户点生成。
  async function extractAudioNode() {
    if (!url || audioBusy) return
    setMenu(null)
    setErr(null)
    setAudioBusy(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/extract-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl: url }),
      })
      const j = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
      if (!res.ok || !j?.url) throw new Error(j?.error || "提取音频失败")
      const pos = getNode(id)?.position ?? { x: 0, y: 0 }
      const newId = uid()
      insertGraph({
        id: newId,
        type: "audio",
        position: { x: pos.x + 380 + 140, y: pos.y + 260 },
        data: {
          title: `${title} · 原声`,
          url: j.url,
          mediaType: "audio/mpeg",
          uploaded: true, // 展示型节点(非生成),不显示 composer
        },
      }, [{ id: `e-${id}-${newId}`, source: id, target: newId, type: "flow", zIndex: -1 }])
    } catch (e) {
      const message = e instanceof Error ? e.message : "提取音频失败"
      setErr(message)
      toast(message, "error")
    } finally {
      setAudioBusy(false)
    }
  }

  // 拆解脚本:视频 → 右侧拉出一个视频拆解节点(视频进、文本出),连线。
  // 不走预设注册表——那套的产物统一是图片节点,而这个节点有自己的类型与参数 UI。
  function spawnVideoScript() {
    if (!url) return
    setMenu(null)
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const newId = uid()
    insertGraph({
      id: newId,
      type: "videoScript",
      position: { x: pos.x + 380 + 140, y: pos.y },
      data: { sourceVideoUrl: url, sourceName: title },
    }, [{ id: `e-${id}-${newId}`, source: id, target: newId, type: "flow", zIndex: -1 }])
  }

  // 衍生 / 抽帧:以本节点为源,右侧拉出一个带内置预设的图片节点,连线。
  // 存 presetKey 而不是把提示词展开进 prompt——参数改了要重新合成,而且提示词措辞以后
  // 会继续打磨,展开就固化在老节点里了。
  function spawnPreset(preset: NodePreset) {
    if (!url) return
    setMenu(null)
    const pos = getNode(id)?.position ?? { x: 0, y: 0 }
    const newId = uid()
    const derived = {
      id: newId,
      type: "image",
      position: { x: pos.x + (kind === "video" ? 380 : 320) + 140, y: pos.y },
      data: {
        title: preset.label,
        presetKey: preset.key,
        presetParams: defaultPresetParams(preset),
        // 源图走参考图通道(生图型要它当 @image1);源视频是抽帧的输入,另立字段
        ...(preset.source === "video" ? { sourceVideoUrl: url } : { seedUrl: url, seedName: title }),
        // 出图参数只对生图型有意义:抽帧的尺寸由源视频比例算出,写了反而误导。
        // 画幅优先级:预设指定 > 源图尺寸推断(重绘类必须跟着源图,宫格常是竖图) > 源节点设置
        ...(preset.action === "generate"
          ? {
              aspectRatio:
                preset.defaults.aspectRatio ??
                // 当前预览等比缩放，优先使用实际显示素材的比例，避免换图后沿用旧尺寸。
                nearestAspect(imageRef.current?.naturalWidth || undefined, imageRef.current?.naturalHeight || undefined) ??
                nearestAspect(d.imgW ?? d.grid?.width, d.imgH ?? d.grid?.height) ??
                d.aspectRatio ??
                "16:9",
              resolution: preset.defaults.resolution ?? d.resolution ?? "2K",
            }
          : {}),
      },
    }
    const links = [{ id: `e-${id}-${newId}`, source: id, target: newId, type: "flow", zIndex: -1 }]

    // 需要连线补齐的槽位:画布上正好只有一个「合适的产出节点」时直接连上,
    // 省掉「拉出来还得自己再连一根线」。多于一个就不猜——槽位 UI 会告诉用户该连什么。
    if (preset.action === "generate") {
      for (const slot of preset.refSlots ?? []) {
        if (slot.from !== "link" || !slot.preferFrom) continue
        const candidates = getNodes().filter((n) => {
          const nd = (n.data ?? {}) as MediaData
          return n.type === "image" && nd.presetKey === slot.preferFrom && !!nd.url
        })
        if (candidates.length === 1) {
          links.push({
            id: `e-${candidates[0].id}-${newId}`,
            source: candidates[0].id,
            target: newId,
            type: "flow",
            zIndex: -1,
          })
        }
      }
    }
    insertGraph(derived, links)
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
      {/* 顶部功能栏(有媒体时):工具组(有 action 的可点、其余占位)+ 分隔 + 标注/预览/下载 */}
      {selected && url && (
        <NodeToolbar position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            {kind === "video" && <ComposeVideo label="剪辑" ids={[id]} sources={[{
              originId: shot ? JSON.stringify([d.scriptNodeId, shot.id]) : id, url, name: d.title || "视频",
            }]} />}
            {cfg.tools.map((t) => {
              const ENABLED = "flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink transition-colors hover:bg-accent"

              // 九宫格(图片)/ 抽帧(视频):列出该源节点的内置预设
              if (t.action === "presets") {
                const presets = presetsForSource(kind === "audio" ? "image" : kind)
                if (presets.length === 0) return null
                // 只有一个预设时直接执行——「只有一项的下拉」是纯粹的多余一次点击
                if (presets.length === 1) {
                  return (
                    <button
                      key={t.label}
                      onClick={() => spawnPreset(presets[0])}
                      className={ENABLED}
                      title={presets[0].description}
                    >
                      <t.icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  )
                }
                return (
                  <div key={t.label} className="relative">
                    <button
                      onClick={() => setPresetMenuOpen((o) => !o)}
                      className={ENABLED}
                      title={`${t.label}:基于本节点衍生一个新节点`}
                    >
                      <t.icon className="h-3.5 w-3.5" />
                      {t.label}
                      <ChevronDown className="h-3 w-3" />
                    </button>
                    {presetMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-[70]" onClick={() => setPresetMenuOpen(false)} />
                        <div className="absolute left-0 top-full z-[71] mt-1 w-56 rounded-xl border border-border bg-card p-1 shadow-xl">
                          {presets.map((p) => (
                            <button
                              key={p.key}
                              onClick={() => {
                                setPresetMenuOpen(false)
                                spawnPreset(p)
                              }}
                              title={p.description}
                              className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-accent"
                            >
                              <span className="flex items-center gap-2 text-xs text-ink">
                                {p.action === "framesGrid" ? (
                                  <LayoutGrid className="h-3.5 w-3.5 text-muted-foreground" />
                                ) : (
                                  <Clapperboard className="h-3.5 w-3.5 text-muted-foreground" />
                                )}
                                {p.label}
                              </span>
                              <span className="pl-[22px] text-[10px] leading-tight text-muted-foreground">
                                {p.description}
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )
              }

              // 音频分离:抽出原声 → 音频节点(可接到生视频节点当 BGM 参考)
              if (t.action === "extractAudio") {
                return (
                  <button
                    key={t.label}
                    onClick={() => void extractAudioNode()}
                    disabled={audioBusy}
                    className={cn(ENABLED, "disabled:opacity-50")}
                    title="音频分离:抽出原声(前 15 秒),可接到生视频节点作 BGM 参考"
                  >
                    {audioBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <t.icon className="h-3.5 w-3.5" />}
                    {t.label}
                  </button>
                )
              }

              // 拆解脚本:整段视频交给 Gemini,拆成带时间戳的制作笔记
              if (t.action === "videoScript") {
                return (
                  <button
                    key={t.label}
                    onClick={() => spawnVideoScript()}
                    className={ENABLED}
                    title="拆解脚本:节奏 / 画面 / 声音 / 表现形式"
                  >
                    <t.icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                )
              }

              return (
                <button
                  key={t.label}
                  disabled
                  title={`${t.label}(即将开放)`}
                  className="flex h-7 cursor-not-allowed items-center gap-1 rounded-md px-2 text-xs text-muted-foreground/60"
                >
                  <t.icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              )
            })}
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
            <span className="text-xs">{localGen ? "确认受理中…" : task?.status === "queued" ? "已排队" : task?.status === "retrying" ? "等待对账" : "生成中…"}{kind === "video" ? "(视频较慢)" : ""}</span>
          </div>
        ) : url ? (
          <MediaPreview
            key={url}
            kind={kind}
            src={url}
            title={title}
            width={d.imgW}
            height={d.imgH}
            imageRef={imageRef}
            selected={selected}
          />
        ) : isGen ? (
          // 图片/视频节点 = 纯 AI 生成,无上传:空态给骨架提示(接图片输入 + 写提示词生成)
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background text-muted-foreground/60">
            <HeadIcon className="h-5 w-5" />
            <span className="w-2/5 space-y-1">
              <span className="block h-1.5 w-2/3 rounded bg-muted" />
              <span className="block h-1.5 w-full rounded bg-muted" />
            </span>
            <span className="text-xs">
              {promptless ? "选中节点,在下方点生成" : "选中节点,在下方输入提示词生成"}
            </span>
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
        {controlMedia && task && (["uncertain", "dead_letter"].includes(task.status) || ["queued", "running", "retrying"].includes(task.status)) && (
          <div className="nodrag flex flex-wrap items-center gap-2 border-t border-border/60 px-2 py-1 text-xs">
            {["queued", "running", "retrying"].includes(task.status) && (
              <button
                className="text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  if (task.status !== "queued" && !await askAction("任务已提交或正在执行，取消仅停止自动应用结果，不保证免除已产生的供应商费用。确认取消？")) return
                  void controlMedia(task.id, "cancel").catch(error => toast(error.message, "error"))
                }}
              >
                {task.status === "queued" ? "取消排队" : "取消自动应用"}
              </button>
            )}
            {["uncertain", "dead_letter"].includes(task.status) && (
              <button
                className="text-vermilion"
                onClick={async () => {
                  const action = task.providerTaskId ? "resume" : "release"
                  if (action === "release" && !await askAction("请先核对供应商订单。解除占用不会撤销已受理的订单，再次生成会产生新费用。确认解除？")) return
                  void controlMedia(task.id, action).catch(error => toast(error.message, "error"))
                }}
              >
                {task.providerTaskId ? (task.stage === "uploading" ? "继续保存素材" : "继续查询原订单") : "已核对订单，解除占用"}
              </button>
            )}
          </div>
        )}
        {task?.error && !genBusy && <p className="px-2 py-1.5 text-xs text-destructive">{task.error}</p>}
        {(() => {
          const alternates = (nodeCandidates ?? []).filter(c => c.result?.url && c.result.url !== url)
          if (!alternates.length) return null
          return (
            <div className="nodrag border-t border-border/60 px-2 py-1.5 text-xs">
              <button
                type="button"
                className="text-vermilion hover:underline"
                onClick={() => setCandidatesOpen(o => !o)}
              >
                {candidatesOpen ? "收起候选结果" : `查看 ${alternates.length} 个候选结果`}
              </button>
              {candidatesOpen && (
                <div className="mt-2 space-y-2">
                  {alternates.slice(0, 6).map(cand => {
                    const candUrl = cand.result!.url
                    return (
                      <div key={cand.id} className="flex items-center gap-2 rounded-lg border border-border bg-background p-1.5">
                        {kind === "video" ? (
                          <video src={candUrl} muted className="h-10 w-16 shrink-0 rounded object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={candUrl} alt="候选" className="h-10 w-16 shrink-0 rounded object-cover" />
                        )}
                        <div className="flex flex-1 items-center justify-end gap-2">
                          <a href={candUrl} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-ink">
                            查看
                          </a>
                          <button
                            type="button"
                            className="font-medium text-vermilion hover:underline"
                            onClick={() => {
                              if (d.scriptNodeId && d.assetId) patchAssetData(d.scriptNodeId, d.assetId, { imageUrl: candUrl })
                              else if (d.scriptNodeId && d.shotId) patchShotPrompt(d.scriptNodeId, d.shotId, kind === "image" ? { frameUrl: candUrl } : { videoUrl: candUrl })
                              else updateNodeData(id, { url: candUrl })
                              setCandidatesOpen(false)
                            }}
                          >
                            采用
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })()}
        {err && <p className="px-2 py-1.5 text-xs text-destructive">{err}</p>}
      </div>

      {/* composer:选中时浮在卡片下方(LibTV 式) */}
      {isGen && selected && (
        <NodeToolbar isVisible={selected} position={Position.Bottom} offset={12}>
          <div className="nodrag nowheel nopan w-[460px] rounded-2xl border border-border bg-card p-3 shadow-xl">
            {/* chips 行(占位);抽帧这类无提示词的预设不需要参考/特效/运镜 */}
            <div className={cn("mb-2 flex items-center gap-1", promptless && "hidden")}>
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

            {/* 内置预设标签:提示词不进输入框,由预设 + 参数现场合成;参数就地调 */}
            {preset && (
              <div className="mb-2 flex items-center gap-1.5">
                <div className="relative">
                  <button
                    onClick={() => preset.params.length > 0 && setPresetParamsOpen((o) => !o)}
                    title={preset.params.length > 0 ? "调整预设参数" : preset.description}
                    className={cn(
                      "flex h-6 items-center gap-1 rounded-full border border-vermilion/40 bg-vermilion/10 px-2 text-[11px] font-medium text-vermilion",
                      preset.params.length === 0 && "cursor-default",
                    )}
                  >
                    <Sparkles className="h-3 w-3" />
                    {preset.label}
                    {preset.params.length > 0 && <Settings2 className="h-3 w-3 opacity-70" />}
                  </button>
                  {presetParamsOpen && preset.params.length > 0 && (
                    <>
                      <div className="fixed inset-0 z-[70]" onClick={() => setPresetParamsOpen(false)} />
                      <div className="absolute left-0 top-full z-[71] mt-1 w-56 space-y-2 rounded-xl border border-border bg-card p-2.5 shadow-xl">
                        {visiblePresetParams(preset, d.presetParams).map((p) => (
                          <div key={p.key} className="flex items-center justify-between gap-2">
                            <span className="shrink-0 text-[11px] text-muted-foreground">{p.label}</span>
                            <Dropdown
                              size="xs"
                              value={d.presetParams?.[p.key] ?? p.default}
                              options={p.options}
                              onChange={(v) =>
                                updateNodeData(id, {
                                  presetParams: { ...defaultPresetParams(preset), ...d.presetParams, [p.key]: v },
                                })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                {/* 拆开预设:把合成好的提示词落进输入框,想改措辞的人有去处(抽帧型没有提示词,不给这个口) */}
                {genPreset && (
                  <button
                    onClick={() =>
                      updateNodeData(id, {
                        presetKey: undefined,
                        presetParams: undefined,
                        prompt: [presetPrompt, d.prompt?.trim()].filter(Boolean).join("\n\n"),
                      })
                    }
                    title="展开为可编辑的提示词(不再跟随预设)"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
                {presetMissingInput && !genPreset?.refSlots && (
                  <span className="text-[10px] text-destructive">
                    {genPreset ? "需要一张参考图(连一个图片节点进来)" : "缺少源视频"}
                  </span>
                )}
                {/* 抽帧结果如实交代:怎么抽的、抽了几帧、有没有少抽/丢弃/截断 */}
                {d.grid && (
                  <span className="text-[10px] text-muted-foreground">
                    {d.grid.mode === "interval" ? `每 ${d.grid.intervalSec}s` : "智能选帧"} · {d.grid.count} 帧 ·{" "}
                    {d.grid.cols}×{d.grid.rows}
                    {/* 上限不是配额:去重后不够就少给,得说清楚,别让人以为抽满了 */}
                    {d.grid.requestedCount !== undefined && d.grid.count < d.grid.requestedCount && (
                      <span className="text-ink">(上限 {d.grid.requestedCount},去重后就这些)</span>
                    )}
                    {d.grid.truncated && <span className="text-destructive">(超 25 格上限,后面的帧已丢弃)</span>}
                    {d.grid.trimmed && <span className="text-destructive">(源超 15s,只用了前 15s)</span>}
                  </span>
                )}
              </div>
            )}

            {asset?.kind === "character" && d.scriptNodeId && <CharacterLooks asset={asset} script={d.scriptNodeId} />}
            {shot && record && d.scriptNodeId && <ShotLooks script={d.scriptNodeId} shot={shot} assets={record.assets} prompt={promptVal} />}
            {/* 参考图:绑定 → 资产图锚定;独立 → 连线进来的图片节点。
                抽帧类预设不吃参考图(源是视频),连进来也用不上,不显示免得以为有用 */}
            {!promptless && (anchorRefs.length > 0 || edgeRefs.length > 0) && (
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
                      <PreviewImage src={r.url} alt={r.name} className="h-full w-full object-cover" />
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

            {/* 无提示词的预设:用一行灰字交代它会做什么(原本是提示词框的占位符在说这件事) */}
            {promptless && preset && (
              <p className="mb-1 text-[11px] leading-relaxed text-muted-foreground">{preset.description}</p>
            )}

            {/* 参考图槽位(多图预设):把「图N ← 哪张图」摊开,说清谁替换谁;缺哪个就指路怎么补 */}
            {presetSlots.length > 0 && (
              <div className="mb-2 space-y-1 rounded-lg border border-border bg-background p-2">
                {presetSlots.map((s) => (
                  <div key={s.label} className="flex items-center gap-1.5 text-[11px]">
                    <span
                      className={cn(
                        "flex h-4 w-7 shrink-0 items-center justify-center rounded text-[10px] font-medium",
                        s.filled ? "bg-vermilion/10 text-vermilion" : "bg-muted text-muted-foreground",
                      )}
                    >
                      图{s.index}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{s.label}</span>
                    {s.filled ? (
                      <>
                        <PreviewImage
                          src={s.filled.url}
                          alt={s.filled.name}
                          className="h-5 w-5 shrink-0 rounded border border-border object-cover"
                        />
                        <span className="truncate text-ink">{s.filled.name}</span>
                      </>
                    ) : (
                      <span className="truncate text-destructive">未连接 · {s.hint}</span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 手写模型侧 token 的静默故障:引用匹配不上 → 参考图根本不下发。
                这条必须常驻(不像「缺素材」那样只放悬浮)—— 提示词看着完全正常,
                不说的话只会觉得「模型不听话」,查不到原因 */}
            {badTokens.length > 0 && (
              <p className="mb-2 rounded-lg border border-border bg-muted/40 px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
                提示词里写了 <span className="font-mono text-ink">{badTokens.slice(0, 3).join(" ")}</span>
                {badTokens.length > 3 ? " 等" : ""}
                ——这些是系统自动转换的产物,手写反而让引用失效。请改成
                <span className="text-ink"> @素材名</span>
                {edgeRefs[0] && <span className="text-ink">(如 @{edgeRefs[0].name})</span>}。
              </p>
            )}

            {/* 参考音频:接了音频节点就明说会当 BGM 参考下发,别让人猜连线有没有生效 */}
            {kind === "video" && audioRefs.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {audioRefs.map((a, i) => (
                  <span
                    key={a.url}
                    title={a.name}
                    className="flex h-6 max-w-[180px] items-center gap-1 rounded-full border border-border bg-background px-2 text-[11px] text-ink"
                  >
                    <AudioLines className="h-3 w-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">{a.name}</span>
                    <span className="shrink-0 text-muted-foreground">@音频{i + 1}</span>
                  </span>
                ))}
                <span className="text-[10px] text-muted-foreground">作 BGM 参考下发</span>
              </div>
            )}

            {/* 提示词(绑定时资产名高亮 + 自动保存) */}
            {!promptless && (
              <HighlightArea
                taRef={promptRef}
                value={promptVal}
                names={bound ? assetNames : edgeRefs.map((r) => r.name)}
                onChange={setPrompt}
                rows={kind === "video" ? 6 : 3}
                maxHeight={224}
                placeholder={
                  // 缺素材的提示已经常驻在上方红条里,占位符不用再抢这件事 ——
                  // 它该继续教「怎么写提示词」
                  bound
                    ? "提示词(自动保存;来自阶段3 合成,可改)"
                    : preset
                      ? `点击生成 · ${preset.description};也可在此补充额外要求(可选)`
                      : inputText
                        ? "已接入文本作提示词,可在此补充/覆盖"
                        : `描述要生成的${cfg.label},参考图可用 @名字 引用…`
                }
                className="rounded-lg border border-border bg-background focus-within:border-foreground"
              />
            )}

            {/* 参数条 + 发送(抽帧类预设没有模型/画幅/画质可调:出图尺寸由源视频比例算出) */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {promptless ? null : kind === "video" ? (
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
                  <Dropdown size="xs" value={aspectRatio} options={aspectOptions} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                  <Dropdown size="xs" value={quality} options={qualityOptions} onChange={(v) => updateNodeData(id, { model: videoModel, quality: v })} />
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
                  {/* 只有支持同步音频的模型显示音频开关。 */}
                  {audioSupported && (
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
                  )}
                </>
              ) : (
                <>
                  <Dropdown size="xs" value={imageModel} options={IMAGE_MODELS} onChange={(v) => updateNodeData(id, { model: v })} />
                  <Dropdown size="xs" value={d.aspectRatio ?? "16:9"} options={ASPECTS} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                  <Dropdown size="xs" value={resolution} options={resolutionOptions} onChange={(v) => updateNodeData(id, { model: imageModel, resolution: v })} />
                </>
              )}
              {/* 右侧:扩写 / 翻译 / 设置(占位,后续接)+ 发送。扩写/翻译对无提示词的预设没有意义 */}
              <span className="ml-auto flex items-center gap-1">
                {!promptless &&
                  (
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
                {/* 用 Tooltip 而不是原生 title:原生要等一两秒才弹,而「按钮为什么是灰的」
                    这件事等不了。悬停区在 Tooltip 的外层 span 上 —— disabled 的按钮
                    在多数浏览器里不触发 mouse 事件,挂在按钮上收不到 */}
                <Tooltip
                  content={
                    refsMissing
                      ? needsVideo
                        ? `${videoLabel} 需要一段参考视频 — 连一个视频节点进来,或换个模型`
                        : bound
                          ? `${videoLabel} 需要参考图 — 在提示词里用 @资产名 引用已有设定图的资产`
                          : `${videoLabel} 需要参考素材，或切到「文生视频」模式`
                      : url
                        ? `重新生成${cfg.label}`
                        : `生成${cfg.label}`
                  }
                >
                  <button
                    onClick={() => void generate()}
                    disabled={genBusy || task?.status === "uncertain" || !canSend}
                    aria-label={url ? `重新生成${cfg.label}` : `生成${cfg.label}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
                  >
                    {genBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                  </button>
                </Tooltip>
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
})

// 只传内容组件实际读取的属性。
export const ImageNode = memo(function ImageNode({ id, data, selected }: NodeProps) {
  return <MediaNode id={id} data={data} selected={selected} kind="image" />
})
// 视频播放状态独立于拖动位置。
export const VideoNode = memo(function VideoNode({ id, data, selected }: NodeProps) {
  return <MediaNode id={id} data={data} selected={selected} kind="video" />
})
// 音频播放状态独立于拖动位置。
export const AudioNode = memo(function AudioNode({ id, data, selected }: NodeProps) {
  return <MediaNode id={id} data={data} selected={selected} kind="audio" />
})
