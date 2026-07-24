"use client"

// 脚本生成器节点:接文本(剧本/故事)→ 三段式生成分镜脚本
//   ① 确认镜头  ② 准备资产(人物/场景/道具)  ③ 合成提示词
// 生成的人物/场景/资产会在镜头描述里高亮,可继续生成图片,批量生视频时被引用。
// 本步先做「节点外壳」:空态(三个建议)+ 组合框(描述剧情 → 生成)+ 端口类型(入 text)。
// 下一步:提交 → AI 生成分镜 → 打开三段式工作台面板(见 spec 阶段1)。

import { memo, useRef, useState } from "react"
import { useNodeConnections, useNodesData, useReactFlow, type NodeProps } from "@xyflow/react"
import { ArrowUp, ChevronDown, FileText, Languages, List, ScrollText, Sparkles, Table2, User, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { modelOptions } from "@/lib/ai/model-registry"
import { NodePorts } from "./node-ports"
import { ScriptWorkbench } from "./script-workbench"
import { MOCK_ASSETS, MOCK_SHOTS } from "./script-mock"

const CHAT_MODELS = modelOptions("chat")

/// 分镜:一条镜头(与工作台表格列对应)。asset 高亮靠 refs(命中的资产 id)。
export type Shot = {
  id: string
  duration?: number
  scene?: string // 画面描述
  shotSize?: string // 景别
  mood?: string // 光影氛围
  dialogue?: string // 对白·旁白
  sfx?: string // 音效
  camera?: string // 运镜
  prompt?: string // 最终提示词
}

export type AssetKind = "character" | "scene" | "prop"
export type ScriptAsset = {
  id: string
  kind: AssetKind
  name: string
  description?: string
  imageUrl?: string
}

export type ScriptData = {
  story?: string // 用户描述 / 接入的剧本
  model?: string // 规范模型 ID
  stage?: 1 | 2 | 3 // 三段式进度
  shots?: Shot[]
  assets?: ScriptAsset[]
}

const SUGGESTIONS = [
  { icon: List, label: "剧本生成分镜脚本" },
  { icon: User, label: "角色生成分镜脚本" },
  { icon: FileText, label: "自己编写分镜脚本" },
]

function stripHtml(html: string) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function ScriptNodeInner({ id, data, selected }: NodeProps) {
  const { updateNodeData } = useReactFlow()
  const d = (data ?? {}) as ScriptData
  const [text, setText] = useState("")
  const [modelOpen, setModelOpen] = useState(false)
  const [open, setOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)

  const model = d.model ?? CHAT_MODELS[0]?.value
  const modelLabel = CHAT_MODELS.find((m) => m.value === model)?.label ?? "模型"

  // 入边:接入的文本节点内容(作为剧本来源)
  const connections = useNodeConnections({ handleType: "target", id })
  const sources = useNodesData(connections.map((c) => c.source))
  const inputText = sources
    .map((s) => stripHtml(((s?.data as { content?: string } | undefined)?.content) ?? ""))
    .filter(Boolean)
    .join("\n\n")
  const hasInput = inputText.length > 0

  const submit = () => {
    const story = text.trim() || inputText
    if (!story) return
    // 骨架期:用示例分镜/资产种入 data 并打开工作台;接 AI 后此处改为调用生成接口。
    const seeded = (d.shots?.length ?? 0) > 0
    updateNodeData(id, {
      story,
      model,
      ...(seeded ? {} : { shots: MOCK_SHOTS, assets: MOCK_ASSETS, stage: 1 }),
    })
    setText("")
    setOpen(true)
  }

  return (
    <div className="relative w-[440px]">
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
          {hasInput && (
            <span className="ml-auto flex items-center gap-1 rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
              已接入文本
            </span>
          )}
        </div>

        {/* 主体:空态(建议) or 已接收剧本 */}
        <div className="min-h-0 px-4 pb-2 pt-5">
          {d.shots?.length ? (
            <div className="flex flex-col gap-3">
              <p className="line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-ink">{d.story}</p>
              <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  {d.shots.length} 镜头 · {d.assets?.length ?? 0} 资产
                </span>
                <button
                  onClick={() => setOpen(true)}
                  className="nodrag flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  打开脚本工作台
                </button>
              </div>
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
                      onClick={() => taRef.current?.focus()}
                      className="nodrag flex items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
                    >
                      <s.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 组合框 */}
        <div className="nodrag nowheel border-t border-border p-2.5">
          <textarea
            ref={taRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            rows={2}
            placeholder="描述剧情片段、故事,为你生成分镜脚本"
            className="nodrag nowheel w-full resize-none bg-transparent px-1.5 py-1 text-sm text-ink outline-none placeholder:text-muted-foreground/50"
          />
          <div className="mt-1.5 flex items-center justify-between">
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
            <div className="flex items-center gap-2.5">
              <Languages className="h-4 w-4 text-muted-foreground/50" />
              <span className="flex items-center gap-0.5 text-xs text-muted-foreground/50">
                <Zap className="h-3 w-3" />6
              </span>
              <button
                onClick={submit}
                disabled={!text.trim() && !hasInput}
                className="nodrag flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
                title="生成分镜脚本"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <NodePorts />

      {open && (
        <ScriptWorkbench data={d} onClose={() => setOpen(false)} onChange={(patch) => updateNodeData(id, patch)} />
      )}
    </div>
  )
}

export const ScriptNode = memo(ScriptNodeInner)
