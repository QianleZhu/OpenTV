"use client"

// 画布自定义节点:左列输入端口、右列输出端口,端口按类型着色。
// 拖线过程中通过 PendingConnectionContext 感知正在拖的类型:
// 兼容的目标端口放大高亮,不兼容的变暗——「只给你看能连的地方」。

import { createContext, memo, useContext, useLayoutEffect, useRef } from "react"
import { gsap } from "gsap"
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { Check, Loader2, Settings2, X } from "lucide-react"
import {
  getNodeType,
  resolvePortType,
  visiblePorts,
  type NodeCategory,
  type PortType,
} from "@/lib/workflow/node-catalog"
import { prefersReducedMotion } from "@/lib/utils"
import type { StepState } from "./use-run-events"

export const PORT_COLOR: Record<PortType, string> = {
  structured: "oklch(0.65 0.06 85)",
  text: "oklch(0.58 0.12 245)",
  image: "oklch(0.62 0.17 40)",
  audio: "oklch(0.58 0.13 155)",
  video: "oklch(0.55 0.16 300)",
  // 数组端口沿用对应标量的同色系(聚合节点的输出、参考图节点的输入)
  "image[]": "oklch(0.62 0.17 40)",
  "audio[]": "oklch(0.58 0.13 155)",
  "video[]": "oklch(0.55 0.16 300)",
}

export const PORT_LABEL: Record<PortType, string> = {
  structured: "结构",
  text: "文本",
  image: "图片",
  audio: "音频",
  video: "视频",
  "image[]": "图片·组",
  "audio[]": "音频·组",
  "video[]": "视频·组",
}

export const CATEGORY_LABEL: Record<NodeCategory, string> = {
  structural: "结构",
  functional: "功能",
  extension: "扩展",
}

export type CatalogNodeData = {
  nodeType: string
  config?: Record<string, unknown>
  [key: string]: unknown
}

export type EditorNode = Node<CatalogNodeData>

/// 正在拖出的连线的源端口类型;null = 没在拖线
export const PendingConnectionContext = createContext<PortType | null>(null)

/// 当前(最新一次)运行的逐节点状态,nodeId → StepState;没有运行时为空表
export const RunStateContext = createContext<Record<string, StepState>>({})

/// 是否播放节点「长出来」入场动画(仅聊天右侧内嵌画布开启;完整 /workflow 页不动)
export const EntranceContext = createContext<boolean>(false)

/// 运行状态 → 节点视觉(环/徽标/透明度)
const RUN_VISUAL: Record<string, { ring: string; dim?: boolean }> = {
  running: {
    ring: "border-vermilion shadow-[0_0_0_4px_color-mix(in_oklch,var(--color-vermilion)_22%,transparent)] animate-pulse",
  },
  succeeded: { ring: "border-[oklch(0.58_0.13_155)]" },
  failed: {
    ring: "border-[oklch(0.55_0.2_25)] shadow-[0_0_0_3px_color-mix(in_oklch,oklch(0.55_0.2_25)_20%,transparent)]",
  },
  skipped: { ring: "border-border", dim: true },
}

function RunBadge({ status }: { status: string }) {
  if (status === "running") {
    return (
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-vermilion text-paper">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
      </span>
    )
  }
  if (status === "succeeded") {
    return (
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[oklch(0.58_0.13_155)] text-paper">
        <Check className="h-2.5 w-2.5" />
      </span>
    )
  }
  if (status === "failed") {
    return (
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[oklch(0.55_0.2_25)] text-paper">
        <X className="h-2.5 w-2.5" />
      </span>
    )
  }
  if (status === "skipped") {
    return <span className="text-[9px] text-muted-foreground">跳过</span>
  }
  return null
}

/// 运行时活动提示条:展示节点内部循环最新一步在做什么(如 Agent 正调用哪个工具)
function ActivityHint({ activities }: { activities: StepState["activities"] }) {
  const latest = activities?.at(-1)
  if (!latest) return null
  const tool = latest.tools.at(-1)
  return (
    <div className="flex items-center gap-1.5 border-b border-border bg-vermilion/5 px-3 py-1">
      <span className="h-1.5 w-1.5 flex-shrink-0 animate-pulse rounded-full bg-vermilion" />
      <span className="truncate text-[10px] text-muted-foreground">
        第 {latest.step} 步 · {tool ? `调用 ${tool.name}` : "推理中…"}
      </span>
    </div>
  )
}

function portDotStyle(type: PortType, emphasis: "normal" | "match" | "dim") {
  return {
    background: PORT_COLOR[type],
    width: emphasis === "match" ? 16 : 12,
    height: emphasis === "match" ? 16 : 12,
    border: "2px solid var(--card)",
    opacity: emphasis === "dim" ? 0.25 : 1,
    boxShadow:
      emphasis === "match"
        ? `0 0 0 4px color-mix(in oklch, ${PORT_COLOR[type]} 35%, transparent)`
        : undefined,
    transition: "all 120ms ease",
  }
}

/// 素材节点的画布内预览(ComfyUI 式):绑定素材后直接在节点上渲染——
/// 图片出图、音频/视频出播放器(挂 nodrag 免得和画布拖拽打架),未绑定给操作提示。
/// url 来自绑定时快照进 config 的 assetUrl(运行时解析仍以 assetId 查库为准)。
function AssetNodePreview({
  nodeType,
  config,
}: {
  nodeType: string
  config?: Record<string, unknown>
}) {
  const url = typeof config?.assetUrl === "string" ? config.assetUrl : ""
  // 提示词名称:下游据此生成「萧炎=@图片N」映射,也是画布上区分同类素材节点的标识
  const label = typeof config?.label === "string" && config.label.trim() ? config.label.trim() : ""

  const media = !url ? (
    <p className="mx-3 mb-2 rounded-md border border-dashed border-border px-2 py-2 text-center text-[10px] text-muted-foreground">
      未绑定素材 · 双击选择
    </p>
  ) : nodeType === "asset_image" ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="素材预览" className="mx-3 mb-2 max-h-28 w-[calc(100%-1.5rem)] rounded-md border border-border object-cover" />
  ) : nodeType === "asset_video" ? (
    <video src={url} controls preload="none" className="nodrag mx-3 mb-2 max-h-28 w-[calc(100%-1.5rem)] rounded-md border border-border" />
  ) : (
    <audio src={url} controls preload="none" className="nodrag mx-3 mb-2 h-8 w-[calc(100%-1.5rem)]" />
  )

  return (
    <>
      {label && (
        <p className="mx-3 mb-1.5 truncate rounded bg-accent/70 px-2 py-0.5 text-[11px] font-medium text-ink">
          {label}
        </p>
      )}
      {media}
    </>
  )
}

/// 预览节点的画布内媒体:读本步 run 输出的媒体 url,按「原始比例」渲染
/// (w 填满节点、h 自适应,不裁剪 object-cover、不限高)。运行前无输出 → 占位提示。
function previewMediaUrl(output: unknown, key: "image" | "video"): string | null {
  if (!output || typeof output !== "object") return null
  const media = (output as Record<string, unknown>)[key]
  const url = media && typeof media === "object" ? (media as { url?: unknown }).url : undefined
  if (typeof url !== "string") return null
  return /^https?:\/\//.test(url) || url.startsWith("/") ? url : null
}

function PreviewNodeMedia({ nodeType, output }: { nodeType: string; output: unknown }) {
  const isVideo = nodeType === "preview_video"
  const url = previewMediaUrl(output, isVideo ? "video" : "image")
  if (!url) {
    return (
      <p className="mx-3 mb-2 rounded-md border border-dashed border-border px-2 py-3 text-center text-[10px] text-muted-foreground">
        运行后在此预览{isVideo ? "视频" : "图片"}
      </p>
    )
  }
  return isVideo ? (
    <video
      src={url}
      controls
      preload="metadata"
      className="nodrag mx-3 mb-2 block h-auto w-[calc(100%-1.5rem)] rounded-md border border-border"
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="预览"
      className="mx-3 mb-2 block h-auto w-[calc(100%-1.5rem)] rounded-md border border-border"
    />
  )
}

export const CatalogNode = memo(function CatalogNode({
  id,
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
}: NodeProps<EditorNode>) {
  const pending = useContext(PendingConnectionContext)
  const runState = useContext(RunStateContext)[id]
  const entrance = useContext(EntranceContext)
  const rootRef = useRef<HTMLDivElement>(null)

  // 内嵌画布里节点「长出来」:挂载时淡入 + 轻微放大(仅入场,不随拖动重放)。
  // 搭建演出时按拓扑顺序错峰(data.revealDelay,输入→输出、从左到右一个个冒出);
  // 无该字段(如用户后加的节点)退回按位置错峰。用 useLayoutEffect 在首帧前置隐藏,
  // 避免「整图先闪一下再逐个重建」。
  useLayoutEffect(() => {
    if (!entrance || !rootRef.current || prefersReducedMotion()) return
    const revealDelay = typeof data.revealDelay === "number" ? data.revealDelay : null
    const delay =
      revealDelay ??
      Math.min(0.5, Math.max(0, positionAbsoluteY * 0.0006 + positionAbsoluteX * 0.0003))
    gsap.fromTo(
      rootRef.current,
      { autoAlpha: 0, scale: 0.9, y: 8 },
      { autoAlpha: 1, scale: 1, y: 0, duration: 0.34, ease: "back.out(1.6)", delay, clearProps: "opacity,visibility,transform" },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅挂载入场一次
  }, [])
  const def = getNodeType(data.nodeType)
  if (!def) return null
  // 只渲染当前 config 下存在的端口(如 Agent 按 JSON 开关二选一)
  const inputs = visiblePorts(def.inputs, data.config)
  const outputs = visiblePorts(def.outputs, data.config)
  const rows = Math.max(inputs.length, outputs.length)
  const hasConfig = (def.configFields?.length ?? 0) > 0
  const runVisual = runState ? RUN_VISUAL[runState.status] : undefined

  return (
    <div
      ref={rootRef}
      className={`w-56 rounded-xl border bg-card shadow-sm transition-[border-color,box-shadow] ${
        runVisual
          ? runVisual.ring
          : selected
            ? "border-vermilion shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-vermilion)_18%,transparent)]"
            : "border-border hover:border-foreground/25"
      } ${runVisual?.dim ? "opacity-45" : ""}`}
    >
      <div className="flex items-center justify-between rounded-t-xl border-b border-border bg-accent/60 px-3 py-2">
        <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
          {def.label}
          {hasConfig && <Settings2 className="h-3 w-3 text-muted-foreground" />}
        </span>
        <span className="flex items-center gap-1.5">
          {runState && <RunBadge status={runState.status} />}
          <span className="text-[10px] text-muted-foreground">
            {CATEGORY_LABEL[def.category]}
          </span>
        </span>
      </div>
      {/* 运行时活动提示:让内部循环(如 Agent 调工具)在节点上就能实时看到,不必展开抽屉 */}
      {runState?.status === "running" && <ActivityHint activities={runState.activities} />}
      <div className="relative py-2">
        {Array.from({ length: rows }).map((_, i) => {
          const input = inputs[i]
          const output = outputs[i]
          const inType = input && resolvePortType(input, data.config)
          const outType = output && resolvePortType(output, data.config)
          const inEmphasis: "normal" | "match" | "dim" = !pending
            ? "normal"
            : pending === inType
              ? "match"
              : "dim"
          return (
            <div key={i} className="relative flex h-8 items-center justify-between px-3">
              {input && inType && (
                <div className="flex items-center gap-1.5">
                  <Handle
                    id={input.name}
                    type="target"
                    position={Position.Left}
                    style={portDotStyle(inType, inEmphasis)}
                  />
                  <span
                    className={`text-xs transition-opacity ${
                      inEmphasis === "dim" ? "opacity-30" : ""
                    } text-foreground/70`}
                  >
                    {input.name}
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    {PORT_LABEL[inType]}
                  </span>
                </div>
              )}
              {output && outType && (
                <div className="ml-auto flex items-center gap-1.5">
                  <span className="text-[9px] text-muted-foreground">
                    {PORT_LABEL[outType]}
                  </span>
                  <span className="text-xs text-foreground/70">{output.name}</span>
                  <Handle
                    id={output.name}
                    type="source"
                    position={Position.Right}
                    style={portDotStyle(outType, pending ? "dim" : "normal")}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
      {/* 素材节点:在节点上直接渲染绑定的素材(图/播放器),不用双击进弹窗才知道绑的是啥 */}
      {data.nodeType.startsWith("asset_") && (
        <AssetNodePreview nodeType={data.nodeType} config={data.config} />
      )}
      {/* 预览节点:运行后按原始比例渲染上游产物(读本步 run 输出) */}
      {data.nodeType.startsWith("preview_") && (
        <PreviewNodeMedia nodeType={data.nodeType} output={runState?.output} />
      )}
    </div>
  )
})
