"use client"

// 右栏 = 节目设定 + 这一集的基本信息。
//
// **这里刻意没有「幕编辑器」。** 内容编辑走左边的 Agent 对话(说哪里不对它来改)——
// 因为幕的内部结构是**类型相关的**(「一图配多句」只是代入式故事这一种;将来接
// Seedance 视频类型,幕里是视频片段),给每种类型手搓一套表单编辑器既写不完也养不起。
// 右栏只放**类型无关**的东西:画幅 / 风格 / 音色 / 角色库,以及这一集的标题。
import { useState } from "react"
import { Download, ImageIcon, Loader2, Volume2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { ASPECT_SIZE, type ShowSettings, type VideoDoc } from "@/lib/video-dsl/schema"
import { STYLE_PACK_SPECS } from "@/lib/video-dsl/style-packs"
import { NARRATOR_VOICES, DEFAULT_VOICE_ID } from "@/lib/workflow/voices"
import { modelOptions } from "@/lib/ai/model-registry"
import { useNdjsonRun } from "./use-ndjson-run"

/// 文字模型选项来自注册表(和画布侧同一个来源)。规范 ID 存节目设定,运行时解析成供应商 ID。
const CHAT_MODELS = modelOptions("chat")

const ASPECT_LABEL: Record<ShowSettings["aspect"], string> = {
  "16:9": "横屏 16:9",
  "9:16": "竖屏 9:16",
  "1:1": "方形 1:1",
}

type RevoiceEvent =
  | { type: "lineAudio"; sceneId: string; lineId: string; audioUrl: string; durationSec: number }
  | { type: "saved"; version: string }
  | { type: "doneVoiceover"; ok: number; total: number }
  | { type: "warn"; message: string }
  | { type: "error"; message: string }
  | { type: "stage"; stage: string; message: string }

export function ShowSettingsPanel({
  projectId,
  episodeId,
  doc,
  show,
  onDocChange,
  onShowChange,
  onLineAudio,
  onSaved,
  onRunningChange,
}: {
  projectId: string
  episodeId: string
  doc: VideoDoc
  show: ShowSettings
  onDocChange: (next: VideoDoc) => void
  onShowChange: (patch: Partial<ShowSettings>) => void
  onLineAudio: (sceneId: string, lineId: string, audioUrl: string, durationSec: number) => void
  onSaved: (version: string) => void
  onRunningChange: (running: boolean) => void
}) {
  const run = useNdjsonRun()
  const [progress, setProgress] = useState<{ done: number } | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const currentVoice = show.voice || DEFAULT_VOICE_ID
  const lineCount = doc.scenes.reduce(
    (n, s) => n + s.lines.filter((l) => l.text.trim()).length,
    0,
  )

  function revoice() {
    if (run.running || lineCount === 0) return
    setProgress({ done: 0 })
    setNote(null)
    onRunningChange(true)
    void run
      .start(
        `/api/projects/${projectId}/episodes/${episodeId}/voiceover`,
        { voice: currentVoice },
        (event: RevoiceEvent) => {
          if (event.type === "lineAudio") {
            setProgress((p) => ({ done: (p?.done ?? 0) + 1 }))
            onLineAudio(event.sceneId, event.lineId, event.audioUrl, event.durationSec)
          } else if (event.type === "saved") {
            onSaved(event.version)
          } else if (event.type === "doneVoiceover") {
            setNote(event.ok === event.total ? `全部完成(${event.ok} 句)` : `完成 ${event.ok}/${event.total} 句`)
          } else if (event.type === "warn" || event.type === "error") {
            setNote(event.message)
          }
        },
      )
      .finally(() => {
        onRunningChange(false)
        setProgress(null)
      })
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      {/* 这一集 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          这一集
        </div>
        <input
          value={doc.title}
          onChange={(e) => onDocChange({ ...doc, title: e.target.value })}
          placeholder="这一集叫什么"
          className="w-full bg-transparent text-sm font-semibold tracking-tight text-ink outline-none placeholder:text-muted-foreground/60"
        />
        {doc.scenes.length > 0 && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            {doc.scenes.length} 幕 · {lineCount} 句 · 内容要改就在左边跟 Agent 说
          </p>
        )}
      </div>

      {/* 节目设定:整档共享,改了影响所有集 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          节目设定 · 影响所有集
        </div>
        <div className="space-y-2.5">
          <Row label="画幅">
            {(Object.keys(ASPECT_SIZE) as ShowSettings["aspect"][]).map((a) => (
              <Chip key={a} active={show.aspect === a} onClick={() => onShowChange({ aspect: a })}>
                {ASPECT_LABEL[a]}
              </Chip>
            ))}
          </Row>
          <Row label="风格包">
            {(Object.keys(STYLE_PACK_SPECS) as ShowSettings["style"][]).map((k) => (
              <Chip key={k} active={show.style === k} onClick={() => onShowChange({ style: k })}>
                {STYLE_PACK_SPECS[k].label}
              </Chip>
            ))}
          </Row>
          <Row label="文字模型(对话 + 剧本共用)">
            <select
              value={show.chatModel || CHAT_MODELS[0]?.value || ""}
              onChange={(e) => onShowChange({ chatModel: e.target.value })}
              className="w-full rounded-md border border-border bg-paper px-2 py-1.5 text-[11px] text-ink outline-none transition-colors focus:border-vermilion"
            >
              {CHAT_MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Row>
        </div>
      </div>

      {/* 旁白音色(节目级)+ 只重配当前集 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5">
          <Volume2 className="h-3 w-3 text-muted-foreground" />
          <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            AI 配音
          </span>
          <div className="ml-auto flex gap-1">
            <Chip active={show.autoVoiceover} onClick={() => onShowChange({ autoVoiceover: true })}>
              开
            </Chip>
            <Chip active={!show.autoVoiceover} onClick={() => onShowChange({ autoVoiceover: false })}>
              关
            </Chip>
          </div>
        </div>
        {!show.autoVoiceover && (
          <p className="mb-1 text-[10px] leading-relaxed text-muted-foreground">
            已关闭 —— 制作时跳过配音,时长按字数估算。下面「导出素材包」拿插画和台词,
            去剪映自己配音、配字幕。
          </p>
        )}
        {show.autoVoiceover && (
        <div className="space-y-1">
          {NARRATOR_VOICES.map((v) => (
            <button
              key={v.id}
              onClick={() => onShowChange({ voice: v.id })}
              disabled={run.running}
              title={v.hint}
              className={cn(
                "block w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:opacity-50",
                v.id === currentVoice
                  ? "border-vermilion bg-vermilion/[0.06]"
                  : "border-border hover:border-foreground/20",
              )}
            >
              <span
                className={cn(
                  "text-[11px] font-medium",
                  v.id === currentVoice ? "text-vermilion" : "text-ink",
                )}
              >
                {v.label}
              </span>
              <span className="ml-1.5 text-[10px] text-muted-foreground">{v.hint}</span>
            </button>
          ))}
        </div>
        )}
        {show.autoVoiceover && lineCount > 0 && (
          <button
            onClick={revoice}
            disabled={run.running}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:border-foreground/20 disabled:opacity-40"
          >
            {run.running ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                重配中 {progress?.done ?? 0}/{lineCount}
              </>
            ) : (
              "用这个音色重配这一集"
            )}
          </button>
        )}
        {note && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{note}</p>}
      </div>

      {/* 导出素材包:插画 + 台词 + SRT。给「去剪映自己配音/精剪」的工作流 */}
      {doc.scenes.length > 0 && (
        <div className="shrink-0 border-b border-border px-4 py-3">
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            导出
          </div>
          <a
            href={`/api/projects/${projectId}/episodes/${episodeId}/export`}
            download
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:border-foreground/20"
          >
            <Download className="h-3 w-3" />
            导出素材包(插画 + 台词 + SRT)
          </a>
          <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
            拿去剪映:插画按序号拖上轨道,台词.txt 整段贴进「文本朗读」或自己念,
            字幕用剪映「识别字幕」自动对齐。
          </p>
        </div>
      )}

      {/* 角色库(节目级):跨集复用定妆图 —— 同一个人在第 1 集和第 40 集是同一张脸 */}
      {show.characters.length > 0 && (
        <div className="shrink-0 border-b border-border px-4 py-3">
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            角色库 · 定妆图(跨集复用)
          </div>
          <div className="flex flex-wrap gap-2">
            {show.characters.map((c) => (
              <div key={c.id} className="flex items-center gap-1.5" title={c.appearance}>
                {c.sheetUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- 供应商/OSS 任意域名,不走 next/image
                  <img
                    src={c.sheetUrl}
                    alt={c.name}
                    className="h-9 w-9 rounded-md border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground">
                    <ImageIcon className="h-3.5 w-3.5" />
                  </div>
                )}
                <span className="text-[11px] text-ink">{c.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
        active
          ? "border-vermilion bg-vermilion/10 text-vermilion"
          : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}
