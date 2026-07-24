"use client"

// 文本节点:画布上最基础的节点(LibTV 流程的入口)——装剧本 / 文案 / 灵感。
// 节点契约雏形:data = { title, text };对外一个 source 端口供下游引用(见 docs/specs/2026-07-24…)。
// 编辑通过 useReactFlow().updateNodeData 写回节点 data,触发画布自动保存。

import { memo } from "react"
import { Handle, Position, useReactFlow, type NodeProps } from "@xyflow/react"
import { FileText } from "lucide-react"
import { cn } from "@/lib/utils"

export type TextNodeData = { title?: string; text?: string }

export const TextNode = memo(function TextNode({ id, data, selected }: NodeProps) {
  const { updateNodeData } = useReactFlow()
  const d = (data ?? {}) as TextNodeData

  return (
    <div
      className={cn(
        "w-72 overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow",
        selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
      )}
    >
      {/* 头部:图标 + 标题(整块可作拖拽把手) */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input
          value={d.title ?? ""}
          onChange={(e) => updateNodeData(id, { title: e.target.value })}
          placeholder="未命名文本"
          className="nodrag w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground/50"
        />
      </div>

      {/* 正文 */}
      <div className="px-3 py-2.5">
        <textarea
          value={d.text ?? ""}
          onChange={(e) => updateNodeData(id, { text: e.target.value })}
          placeholder="写点什么…剧本 / 文案 / 灵感"
          rows={5}
          className="nodrag nowheel max-h-64 w-full resize-none bg-transparent text-[13px] leading-relaxed text-ink outline-none placeholder:text-muted-foreground/50 [field-sizing:content]"
        />
      </div>

      {/* 端口:左入右出(数据引用 / 血缘) */}
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-card !bg-muted-foreground"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-card !bg-vermilion"
      />
    </div>
  )
})
