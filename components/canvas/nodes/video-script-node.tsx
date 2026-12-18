"use client"

// 视频拆解节点:接一个视频 → 出一段「制作笔记」文本(节奏 / 画面 / 声音 / 表现形式 / 可复用模板)。
// 这是画布上唯一「视频进、文本出」的节点(端口 in:["video"] / out:"text"),所以是独立类型,
// 不是图片预设的一种——预设的产物统一是图片节点。
//
// 结果存 data.content(和文本节点同一个字段名),下游读文本的地方经 isTextSource 一并认它,
// 于是拆出来的脚本可以直接喂给脚本节点 / 生图生视频节点的提示词。
//
// 模型必须能吃整段视频(Gemini 原生端点);下拉里只列 videoInput=true 的模型,
// 一个都没有时直接把按钮禁掉并说明,不静默降级成抽帧。

import { memo, useRef, useState } from "react"
import { NodeToolbar, Position, useNodeConnections, useNodesData, type NodeProps } from "@xyflow/react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Check, Copy, Download, Loader2, RotateCcw, ScanText, Send, Video } from "lucide-react"
import { cn } from "@/lib/utils"
import { resolveCanonicalModel, videoInputModelOptions } from "@/lib/ai/model-registry"
import {
  DEFAULT_TEMPLATE_KEY,
  findScriptTemplate,
  scriptTemplateOptions,
} from "@/lib/video-script/templates"
import { useCanvasStore } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { Dropdown, RichDropdown } from "./dropdown"
import { HighlightArea } from "./highlight-area"
import { useToast } from "@/components/ui/toast"

export type VideoScriptData = {
  title?: string
  /// 拆解结果(Markdown)。字段名与文本节点一致,下游按文本源读取
  content?: string
  /// 固化的源视频(从视频节点「拆解脚本」拉出来时写死;也可以后期连线覆盖)
  sourceVideoUrl?: string
  sourceName?: string
  model?: string
  /// 拆解模板(通用 / 穿搭复刻 / 短剧…)。垂类差异全在模板里,机制是通用的
  template?: string
  /// 拆解提示词。为空 = 用该模板的默认文案(输入框里显示的就是它,改了才存进这里)
  prompt?: string
  /// 上次拆解时源视频超 15s 被截断
  trimmed?: boolean
}

const PROSE =
  "text-[12px] leading-relaxed text-ink [&_h2]:mb-1 [&_h2]:mt-3 [&_h2]:text-[13px] [&_h2]:font-semibold [&_h2:first-child]:mt-0 [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-[12px] [&_h3]:font-medium [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5 [&_strong]:font-semibold [&_table]:my-1.5 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:bg-accent [&_th]:px-1.5 [&_th]:py-1 [&_th]:text-left [&_th]:text-[11px] [&_td]:border [&_td]:border-border [&_td]:px-1.5 [&_td]:py-1 [&_td]:text-[11px] [&_hr]:my-2 [&_hr]:border-t [&_hr]:border-border"

export const VideoScriptNode = memo(function VideoScriptNode({ id, data, selected }: NodeProps) {
  const toast = useToast()
  const { updateNodeData } = useCanvasStore(s => s.graph)
  const projectId = useCanvasStore(s => s.projectId)
  const d = (data ?? {}) as VideoScriptData
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const promptRef = useRef<HTMLTextAreaElement>(null)

  // 源视频:连线进来的视频节点优先(跟着上游变),否则用固化的 sourceVideoUrl
  const connections = useNodeConnections({ handleType: "target", id })
  const sources = useNodesData(connections.map((c) => c.source))
  const linked = sources
    .map((s) => {
      const dd = (s?.data ?? {}) as { url?: string; title?: string; filename?: string }
      return s?.type === "video" && dd.url ? { url: dd.url, name: dd.title || dd.filename || "视频" } : null
    })
    .find(Boolean)
  const videoUrl = linked?.url ?? d.sourceVideoUrl
  const videoName = linked?.name ?? d.sourceName

  const models = videoInputModelOptions()
  const savedModel = resolveCanonicalModel("chat", d.model)
  const model = models.some((m) => m.value === savedModel) ? savedModel : models[0]?.value
  const templates = scriptTemplateOptions()
  const templateKey = d.template ?? DEFAULT_TEMPLATE_KEY
  const template = findScriptTemplate(templateKey)
  // 输入框里直接显示模板的默认文案(不是 placeholder):用户能看见、能改、能删回默认
  const promptVal = d.prompt ?? template.prompt
  const promptEdited = promptVal.trim() !== template.prompt.trim()

  async function run() {
    if (busy || !videoUrl || !model) return
    setErr(null)
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/video-script`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl, model, template: templateKey, prompt: promptVal }),
      })
      const j = (await res.json().catch(() => null)) as
        | { text?: string; trimmed?: boolean; error?: string }
        | null
      if (!res.ok || !j?.text) throw new Error(j?.error || "拆解失败")
      updateNodeData(id, { content: j.text, trimmed: j.trimmed })
    } catch (e) {
      const message = e instanceof Error ? e.message : "拆解失败"
      setErr(message)
      // 节点可能在视口外/被折叠,内联那行字看不见——再喊一声,没配密钥的给条去处
      toast(
        message,
        "error",
        message.includes("密钥") ? { action: { href: "/settings", label: "去「设置 → AI 服务」填写 →" } } : undefined,
      )
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!d.content) return
    try {
      await navigator.clipboard.writeText(d.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板 API 在非 HTTPS(线上备案前那阵)会不可用——退到选中文本手动复制
      toast("复制失败,请在卡片里直接选中文本复制", "error")
    }
  }

  function download() {
    if (!d.content) return
    const name = `${(d.title || "视频拆解").replace(/[/\\?%*:|"<>]/g, "_")}.md`
    const url = URL.createObjectURL(new Blob([d.content], { type: "text/markdown;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="relative w-[420px]">
      <NodePorts />

      {/* 顶部功能栏(有结果时):复制全文 / 下载 .md —— 对产物的操作放上面,生成参数放下面 */}
      {selected && d.content && (
        <NodeToolbar position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              onClick={() => void copy()}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink transition-colors hover:bg-accent"
              title="复制全文(Markdown)"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-sage" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "已复制" : "复制"}
            </button>
            <button
              onClick={() => download()}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink transition-colors hover:bg-accent"
              title="下载为 .md 文件"
            >
              <Download className="h-3.5 w-3.5" />
              下载
            </button>
          </div>
        </NodeToolbar>
      )}

      {/* 标题:浮在卡片上方(与媒体节点一致) */}
      <div className="mb-1 flex items-center gap-1.5 px-1">
        <ScanText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate text-xs font-medium text-ink">{d.title || "视频拆解"}</span>
        {videoName && <span className="truncate text-[11px] text-muted-foreground">· {videoName}</span>}
      </div>

      <div
        className={cn(
          "relative w-full cursor-grab overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        {busy ? (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-vermilion" />
            <span className="text-xs">拆解中…(要看完整段视频,约 1 分钟)</span>
          </div>
        ) : d.content ? (
          // nodrag + select-text:不加的话 React Flow 会把这里的按下拖动当成拖节点/平移画布,
          // 鼠标根本划不出选区,「复制一段」就成了不可能的事
          <div className="nodrag nowheel max-h-[420px] cursor-auto select-text overflow-auto p-3">
            <div className={PROSE}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.content}</ReactMarkdown>
            </div>
          </div>
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background px-6 text-center text-muted-foreground/70">
            <Video className="h-5 w-5" />
            <span className="text-xs">
              {videoUrl ? "选中节点,在下方点拆解" : "把一个视频节点连到左边的输入点"}
            </span>
          </div>
        )}
      </div>

      {d.trimmed && (
        <p className="mt-1 px-1 text-[10px] text-muted-foreground">
          源视频超过 15 秒,拆的是<span className="text-destructive">前 15 秒</span>
        </p>
      )}
      {err && <p className="mt-1 px-1 text-[10px] text-destructive">{err}</p>}

      {/* composer:参数 + 拆解 */}
      <NodeToolbar isVisible={selected} position={Position.Bottom} offset={12}>
        <div className="nodrag nowheel nopan w-[420px] rounded-2xl border border-border bg-card p-3 shadow-xl">
          <div className="mb-1.5 flex items-start justify-between gap-2">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              整段视频(画面 + 音轨)交给模型拆解。拆什么由模板决定,下面的提示词可以直接改;
              该模板的术语表与铁律随请求固定下发。超过 {template.maxSeconds} 秒只拆前
              {template.maxSeconds} 秒。
            </p>
            {promptEdited && (
              <button
                onClick={() => updateNodeData(id, { prompt: undefined })}
                title="恢复默认提示词"
                className="flex h-6 shrink-0 items-center gap-1 rounded-lg border border-border px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" />
                恢复默认
              </button>
            )}
          </div>

          {/* 拆解提示词:默认文案直接铺在里面,可改。@图片N/@音频N 这类位置引用会高亮 */}
          <HighlightArea
            taRef={promptRef}
            value={promptVal}
            names={[]}
            onChange={(v) => updateNodeData(id, { prompt: v })}
            rows={8}
            maxHeight={260}
            className="mb-2 rounded-lg border border-border bg-background focus-within:border-foreground"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <RichDropdown
              value={templateKey}
              options={templates.map((t) => ({ ...t, icon: ScanText }))}
              header="拆解模板"
              // 换模板 = 换一套提示词;清掉 prompt 让输入框显示新模板的默认文案。
              // 用户改过的内容会被覆盖——但输入框里立刻能看到变化,不是暗改
              onChange={(v) => updateNodeData(id, { template: v, prompt: undefined })}
            />
            {models.length > 0 ? (
              <Dropdown size="xs" value={model} options={models} onChange={(v) => updateNodeData(id, { model: v })} />
            ) : (
              <span className="text-[11px] text-destructive">当前没有可读视频的模型</span>
            )}
            <span className="ml-auto flex items-center gap-1">
              <button
                onClick={() => void run()}
                disabled={busy || !videoUrl || !model}
                title={!videoUrl ? "先连一个视频节点" : d.content ? "重新拆解" : "拆解"}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </span>
          </div>
        </div>
      </NodeToolbar>
    </div>
  )
})
