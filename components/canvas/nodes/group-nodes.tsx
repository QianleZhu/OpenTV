"use client"

// 组壳:纯容器 + 批量执行(整组生成)。
// 组里真正的实体是统一的 图片/视频 节点(media-node,带 assetId/shotId 绑定),
// 引用关系 = 连线(资产图节点 → 引用它的脚本/分镜图/分镜视频节点)。

import { memo, useState } from "react"
import { NodeToolbar, Position, type NodeProps } from "@xyflow/react"
import { Clapperboard, Images, Loader2, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import { useCanvas } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { generateShotMedia, useStoryboard } from "./storyboard-store"

type ShellData = { scriptNodeId?: string; kind?: "frames" | "videos"; title?: string }

function GroupShellInner({ data, selected }: NodeProps) {
  const d = (data ?? {}) as ShellData
  const { projectId } = useCanvas()
  const { record, busy } = useStoryboard(projectId, d.scriptNodeId)
  const kind = d.kind // frames | videos | undefined(资产组)
  const [batching, setBatching] = useState(false)

  const shots = record?.shots ?? []
  const missing =
    kind === "frames"
      ? shots.filter((s) => !s.frameUrl && s.imagePrompt)
      : kind === "videos"
        ? shots.filter((s) => !s.videoUrl && s.videoPrompt)
        : []
  const done =
    kind === "frames"
      ? shots.filter((s) => s.frameUrl).length
      : kind === "videos"
        ? shots.filter((s) => s.videoUrl).length
        : (record?.assets ?? []).filter((a) => a.imageUrl).length
  const total = kind ? shots.length : (record?.assets ?? []).length

  const batchAll = async () => {
    if (!d.scriptNodeId || !kind) return
    setBatching(true)
    try {
      for (const s of missing) {
        try {
          await generateShotMedia(d.scriptNodeId, kind === "frames" ? "frame" : "video", s.id)
        } catch {
          /* 单格失败跳过继续 */
        }
      }
    } finally {
      setBatching(false)
    }
  }

  const Icon = kind === "videos" ? Clapperboard : Images
  return (
    <div
      className={cn(
        "h-full w-full rounded-2xl border-2 border-dashed bg-card/40 transition-colors",
        selected ? "border-foreground/40" : "border-border",
      )}
    >
      {kind && (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              onClick={() => void batchAll()}
              disabled={batching || busy.size > 0 || missing.length === 0}
              className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              {batching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {batching ? "整组生成中…" : `整组生成(${missing.length})`}
            </button>
          </div>
        </NodeToolbar>
      )}
      <div className="flex items-center gap-1.5 px-3 py-2">
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium text-ink">{d.title || "组"}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {done}/{total}
        </span>
      </div>
      {/* 分镜图/视频组壳:左侧入端点,承接「脚本 → 壳」的数据脉络线(资产组壳无边,不需要) */}
      {kind && <NodePorts output={false} />}
    </div>
  )
}
export const GroupShellNode = memo(GroupShellInner)
