"use client"

import { ComposeVideo } from "./compose-video"

// 组壳:纯容器 + 批量执行(整组生成)。
// 组里真正的实体是统一的 图片/视频 节点(media-node,带 assetId/shotId 绑定),
// 引用关系 = 连线(资产图节点 → 引用它的脚本/分镜图/分镜视频节点)。

import { memo, useState } from "react"
import { NodeToolbar, Position, type NodeProps } from "@xyflow/react"
import { Clapperboard, Download, Images, Loader2, Sparkles } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import { useCanvasStore } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { generateShotMedia, useStoryboard } from "./storyboard-store"

type ShellData = { scriptNodeId?: string; kind?: "frames" | "videos"; title?: string }

function GroupShellInner({ id, data, selected }: NodeProps) {
  const d = (data ?? {}) as ShellData
  const projectId = useCanvasStore(s => s.projectId)
  const toast = useToast()
  const { record, busy } = useStoryboard(projectId, d.scriptNodeId)
  const kind = d.kind // frames | videos | undefined(资产组)
  const [batching, setBatching] = useState(false)
  const [downloading, setDownloading] = useState(false)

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

  // 打包下载:按分镜顺序命名的 zip(01.mp4、02.mp4…),给剪辑用。
  // 不用 <a download> 裸链接:打包要几十秒且出错时浏览器装死(同工作流侧 export-button 的教训)
  const downloadAll = async () => {
    if (!d.scriptNodeId || !kind || downloading) return
    setDownloading(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/storyboard/export?nodeId=${d.scriptNodeId}&kind=${kind}`)
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? `HTTP ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = kind === "videos" ? "分镜视频包.zip" : "分镜图包.zip"
      document.body.appendChild(a)
      a.click()
      a.remove()
      // 撤销要等下载真正开始,立刻 revoke 会把大文件掐断
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
      toast("素材包已开始下载", "success", {
        description: `${(blob.size / 1024 / 1024).toFixed(0)}MB —— 按分镜顺序命名(01、02…),含分镜对照.txt`,
      })
    } catch (e) {
      toast("打包下载失败", "error", { description: e instanceof Error ? e.message : "请稍后重试" })
    } finally {
      setDownloading(false)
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
            {kind === "videos" && <ComposeVideo label="一键合成" ids={[id]} sources={shots.map((shot, i) => ({
              name: "第 " + (i + 1) + " 镜", url: shot.videoUrl, originId: JSON.stringify([d.scriptNodeId, shot.id]),
            }))} />}
            {done > 0 && (
              <button
                onClick={() => void downloadAll()}
                disabled={downloading}
                title={`按分镜顺序命名打包(01、02…),缺的序号跳过,方便剪辑对位`}
                className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {downloading ? "打包中…(视频多要等一会)" : `打包下载(${done})`}
              </button>
            )}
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
      {kind && <NodePorts output={kind === "videos"} />}
    </div>
  )
}
export const GroupShellNode = memo(GroupShellInner)
