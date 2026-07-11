"use client"

// 画布自定义节点:左列输入端口、右列输出端口,端口按类型着色。
// 拖线过程中通过 PendingConnectionContext 感知正在拖的类型:
// 兼容的目标端口放大高亮,不兼容的变暗——「只给你看能连的地方」。

import { createContext, memo, useContext } from "react"
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { Settings2 } from "lucide-react"
import {
  getNodeType,
  resolvePortType,
  type NodeCategory,
  type PortType,
} from "@/lib/workflow/node-catalog"

export const PORT_COLOR: Record<PortType, string> = {
  structured: "oklch(0.65 0.06 85)",
  text: "oklch(0.58 0.12 245)",
  image: "oklch(0.62 0.17 40)",
  audio: "oklch(0.58 0.13 155)",
  video: "oklch(0.55 0.16 300)",
}

export const PORT_LABEL: Record<PortType, string> = {
  structured: "结构",
  text: "文本",
  image: "图片",
  audio: "音频",
  video: "视频",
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

export const CatalogNode = memo(function CatalogNode({
  data,
  selected,
}: NodeProps<EditorNode>) {
  const pending = useContext(PendingConnectionContext)
  const def = getNodeType(data.nodeType)
  if (!def) return null
  const rows = Math.max(def.inputs.length, def.outputs.length)
  const hasConfig = (def.configFields?.length ?? 0) > 0

  return (
    <div
      className={`w-56 rounded-xl border bg-card shadow-sm transition-all ${
        selected
          ? "border-vermilion shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-vermilion)_18%,transparent)]"
          : "border-border hover:border-foreground/25"
      }`}
    >
      <div className="flex items-center justify-between rounded-t-xl border-b border-border bg-accent/60 px-3 py-2">
        <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
          {def.label}
          {hasConfig && <Settings2 className="h-3 w-3 text-muted-foreground" />}
        </span>
        <span className="text-[10px] text-muted-foreground">
          {CATEGORY_LABEL[def.category]}
        </span>
      </div>
      <div className="relative py-2">
        {Array.from({ length: rows }).map((_, i) => {
          const input = def.inputs[i]
          const output = def.outputs[i]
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
    </div>
  )
})
