"use client"

// 右栏 = 节目设定 + 这一集的基本信息。
//
// **这里刻意没有「幕编辑器」。** 内容编辑走左边的 Agent 对话(说哪里不对它来改)——
// 因为幕的内部结构是**类型相关的**(「一图配多句」只是代入式故事这一种;将来接
// Seedance 视频类型,幕里是视频片段),给每种类型手搓一套表单编辑器既写不完也养不起。
// 右栏只放**类型无关**的东西:画幅 / 风格 / 音色 / 角色库,以及这一集的标题。
import { ImageIcon } from "lucide-react"
import { Input } from "@base-ui/react/input"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { ASPECT_SIZE, type ShowSettings, type VideoDoc } from "@/lib/video-dsl/schema"
import { STYLE_PACK_SPECS } from "@/lib/video-dsl/style-packs"
import { modelOptions, resolveCanonicalModel } from "@/lib/ai/model-registry"
import { voiceOptions } from "@/lib/ai/voice-registry"
import { ExportButton } from "./export-button"

/// 文字模型选项来自注册表(和画布侧同一个来源)。规范 ID 存节目设定,运行时解析成供应商 ID。
const CHAT_MODELS = modelOptions("chat")
const VOICES = [{ value: "", label: "供应商默认音色" }, ...voiceOptions()]

const ASPECT_LABEL: Record<ShowSettings["aspect"], string> = {
  "16:9": "横屏 16:9",
  "9:16": "竖屏 9:16",
  "1:1": "方形 1:1",
}

// 编辑节目共享设定及生成稿标题。
export function ShowSettingsPanel({
  projectId,
  episodeId,
  doc,
  show,
  onDocChange,
  onShowChange,
}: {
  projectId: string
  episodeId: string
  doc: VideoDoc
  show: ShowSettings
  onDocChange: (next: VideoDoc) => void
  onShowChange: (patch: Partial<ShowSettings>) => void
}) {
  const lineCount = doc.scenes.reduce(
    (n, s) => n + s.lines.filter((l) => l.text.trim()).length,
    0,
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      {/* 这一集 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          这一集
        </div>
        <Input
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
          <Row label="旁白音色">
            <Select value={show.narrationVoice} options={VOICES}
              onChange={(narrationVoice) => onShowChange({ narrationVoice })} />
          </Row>
          <Row label="风格包">
            {(Object.keys(STYLE_PACK_SPECS) as ShowSettings["style"][]).map((k) => (
              <Chip key={k} active={show.style === k} onClick={() => onShowChange({ style: k })}>
                {STYLE_PACK_SPECS[k].label}
              </Chip>
            ))}
          </Row>
          <Row label="文字模型(对话 + 剧本共用)">
            <Select
              value={resolveCanonicalModel("chat", show.chatModel)}
              onChange={(chatModel) => onShowChange({ chatModel })}
              options={CHAT_MODELS}
            />
          </Row>
        </div>
      </div>

      {/* 导出素材包:插画 + 台词 + SRT。给「去剪映自己配音/精剪」的工作流 */}
      {doc.scenes.length > 0 && (
        <div className="shrink-0 border-b border-border px-4 py-3">
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            导出
          </div>
          <ExportButton
            projectId={projectId}
            episodeId={episodeId}
            filename={doc.title || "素材包"}
            label="导出素材包(插画 + 台词 + SRT)"
            className="w-full justify-center px-3 py-1.5"
          />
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

// 将同一设定的控件放在同一组。
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-1 [&>div]:w-full">{children}</div>
    </div>
  )
}

// 复用按钮的焦点、反馈和禁用样式表现可选设定。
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
    <Button size="xs" variant="outline" aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
        active
          ? "border-vermilion bg-vermilion/10 text-vermilion"
          : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink",
      )}
    >
      {children}
    </Button>
  )
}
