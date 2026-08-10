"use client"

// 脚本三段式工作台(全屏面板,对齐参考图3的布局):
//   ① 确认镜头(分镜表,每项可编辑)  ② 准备资产(人物/场景/道具)  ③ 合成提示词
// 逐段确认推进(← 上一步 / → 下一步)。人物·场景·道具在画面描述里高亮。
// 数据来自 data(脚本节点提交后由 AI 生成);编辑经 onChange({shots|assets|stage}) 落库。
// 三段全部完成后「批量生视频」可点:经 onBatchVideo 关掉工作台、在画布上拉出分镜视频组。

import { Fragment, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ArrowRight, Check, ChevronLeft, FolderOpen, Image as ImageIcon, Loader2, Plus, Sparkles, Trash2, Upload, X, ZoomIn } from "lucide-react"
import { cn } from "@/lib/utils"
import { modelOptions } from "@/lib/ai/model-registry"
import { SHOT_SIZES, type AssetKind, type ScriptAsset, type ScriptData, type Shot } from "@/lib/script/types"
import { AssetLibrary } from "../asset-library"
import { HighlightArea } from "./highlight-area"
import { Dropdown } from "./dropdown"

// 生图模型选项:当前注册表只启用 gpt-image-2(其余在 model-registry 里注释掉);
// 取消注释即自动多出选项。
const IMAGE_MODELS = modelOptions("image")
// 合成提示词用的文本模型选项(阶段3 弹窗里选)
const COMPOSE_MODELS = modelOptions("chat")

const STAGES = [
  { n: 1 as const, label: "确认镜头" },
  { n: 2 as const, label: "准备资产" },
  { n: 3 as const, label: "合成提示词" },
]

const KIND_LABEL: Record<AssetKind, string> = { character: "人物", scene: "场景", prop: "道具" }
const KIND_ORDER: AssetKind[] = ["character", "scene", "prop"]

/// 分镜里可编辑的字段 → 用哪种编辑器
type EditField = "duration" | "scene" | "shotSize" | "mood" | "dialogue" | "sfx" | "camera"

/// 在画面描述里把命中的资产名高亮(单一强调色,按名长优先匹配避免子串抢占)
function Highlighted({ text, names }: { text: string; names: string[] }) {
  if (!text) return <span className="text-muted-foreground/40">—</span>
  if (names.length === 0) return <>{text}</>
  const esc = names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const re = new RegExp(`(${esc.join("|")})`, "g")
  return (
    <>
      {text.split(re).map((p, i) =>
        names.includes(p) ? (
          <span key={i} className="rounded bg-vermilion/10 px-1 font-medium text-vermilion">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

export type AssetActions = {
  onPatchAsset: (assetId: string, patch: Partial<ScriptAsset>) => void
  onGenerateAsset: (assetId: string, opts?: { model?: string; prompt?: string; refImages?: string[] }) => Promise<void>
  onUploadAsset: (assetId: string, file: File) => Promise<void>
  /// 从资产库挑一张已有的图当形象(不重新生成、不上传)
  onPickAssetImage: (assetId: string, url: string) => Promise<void>
  onUploadRef: (file: File) => Promise<string>
  onAddAsset: (kind: AssetKind) => Promise<string>
  onDeleteAsset: (assetId: string) => Promise<void>
}

export function ScriptWorkbench({
  projectId,
  data,
  onClose,
  onChange,
  onPatchAsset,
  onGenerateAsset,
  onUploadAsset,
  onPickAssetImage,
  onUploadRef,
  onAddAsset,
  onDeleteAsset,
  onComposeShot,
  onBatchVideo,
}: {
  projectId: string
  data: ScriptData
  onClose: () => void
  onChange: (patch: Partial<ScriptData>) => void
  onComposeShot: (shotId: string, model?: string) => Promise<void>
  onBatchVideo: () => void
} & AssetActions) {
  const stage = data.stage ?? 1
  const shots = data.shots ?? []
  const assets = data.assets ?? []
  const assetNames = assets.map((a) => a.name)
  const characterNames = assets.filter((a) => a.kind === "character").map((a) => a.name)
  const generated = assets.filter((a) => a.imageUrl).length
  const composed = shots.filter((s) => s.videoPrompt).length
  // 各阶段真实完成态:顶栏 ✓ 与「批量生视频」可点性都按它判定(和节点卡片状态线同一套口径),
  // 只看 stage 大小会让第 3 步永远打不上勾。
  const stageDone: Record<1 | 2 | 3, boolean> = {
    1: shots.length > 0,
    2: assets.length > 0 && generated === assets.length,
    3: shots.length > 0 && composed === shots.length,
  }

  const editShot = (shotId: string, patch: Partial<Shot>) =>
    onChange({ shots: shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)) })
  const deleteShot = (shotId: string) => onChange({ shots: shots.filter((s) => s.id !== shotId) })
  const addShot = () => {
    const nextId = String(shots.reduce((m, s) => Math.max(m, Number(s.id) || 0), 0) + 1)
    onChange({
      shots: [
        ...shots,
        { id: nextId, duration: 5, scene: "", shotSize: "中景", mood: "", dialogue: "", sfx: "", camera: "" },
      ],
    })
  }

  const subtitle = (n: 1 | 2 | 3) =>
    n === 1
      ? `${shots.length} 个镜头已就绪`
      : n === 2
        ? `${generated}/${assets.length} 已生成${assets.length - generated > 0 ? `、还差 ${assets.length - generated} 个` : ""}`
        : `${composed}/${shots.length} 已合成`

  // 阶段2 资产生图/上传的忙碌 + 错误 状态提升到这里,便于「一键生成所有资产」并发触发时
  // 卡片/抽屉与批量共用同一套 spinner。
  const [assetBusy, setAssetBusy] = useState<Set<string>>(new Set())
  const [assetErr, setAssetErr] = useState<string | null>(null)
  const runAsset = async (id: string, fn: () => Promise<void>) => {
    setAssetErr(null)
    setAssetBusy((p) => new Set(p).add(id))
    try {
      await fn()
    } catch (e) {
      setAssetErr(e instanceof Error ? e.message : "操作失败")
    } finally {
      setAssetBusy((p) => {
        const n = new Set(p)
        n.delete(id)
        return n
      })
    }
  }
  const missingAssets = assets.filter((a) => !a.imageUrl)
  const batchGenerate = async () => {
    const queue = [...missingAssets]
    // 并发 3 个 worker,避免一次打太多生图请求
    const worker = async () => {
      for (let a = queue.shift(); a; a = queue.shift()) await runAsset(a.id, () => onGenerateAsset(a.id))
    }
    await Promise.all([worker(), worker(), worker()])
  }

  // 阶段3 合成提示词:忙碌/错误状态 + 打开中的分镜编辑弹窗;批量并发 3
  const [composeBusy, setComposeBusy] = useState<Set<string>>(new Set())
  const [composeErr, setComposeErr] = useState<string | null>(null)
  const [promptShotId, setPromptShotId] = useState<string | null>(null)
  const runCompose = async (shotId: string, model?: string) => {
    setComposeErr(null)
    setComposeBusy((p) => new Set(p).add(shotId))
    try {
      await onComposeShot(shotId, model)
    } catch (e) {
      setComposeErr(e instanceof Error ? e.message : "合成失败")
    } finally {
      setComposeBusy((p) => {
        const n = new Set(p)
        n.delete(shotId)
        return n
      })
    }
  }
  const missingCompose = shots.filter((s) => !s.videoPrompt)
  // 批量合成必须「按镜号严格串行」:第 N 镜要拿第 N-1 镜刚合成的视觉风格锁/结束状态做承接,
  // 并发会失去镜间连续性(这是分镜提示词质量的关键,不是性能取舍)。
  const batchCompose = async () => {
    for (const s of missingCompose) await runCompose(s.id)
  }
  const promptShot = promptShotId ? (shots.find((s) => s.id === promptShotId) ?? null) : null

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {/* 顶栏:步骤条 + 进度 + 关闭 */}
      <header className="flex shrink-0 items-center gap-4 border-b border-border px-5 py-3">
        <nav className="mx-auto flex items-center">
          {STAGES.map((s, i) => {
            const active = s.n === stage
            const done = s.n < stage || stageDone[s.n]
            return (
              <div key={s.n} className="flex items-center">
                <button
                  onClick={() => onChange({ stage: s.n })}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-1.5 transition-colors",
                    active ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      done
                        ? "bg-vermilion text-paper"
                        : active
                          ? "bg-ink text-paper"
                          : "border border-border text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : s.n}
                  </span>
                  <span className="text-left">
                    <span className={cn("block text-sm font-medium", active ? "text-ink" : "text-muted-foreground")}>
                      {s.label}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">{subtitle(s.n)}</span>
                  </span>
                </button>
                {i < STAGES.length - 1 && <span className="mx-2 h-px w-16 bg-border" />}
              </div>
            )
          })}
        </nav>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">{stage}/3 · 完成后可批量生视频</span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* 内容 */}
      <div className="min-h-0 flex-1 overflow-auto">
        {stage === 1 && (
          <ShotTable
            shots={shots}
            names={assetNames}
            characters={characterNames}
            onEdit={editShot}
            onDelete={deleteShot}
            onOpenPrompt={setPromptShotId}
          />
        )}
        {stage === 2 && (
          <AssetGrid
            projectId={projectId}
            assets={assets}
            shots={shots}
            busy={assetBusy}
            err={assetErr}
            runAsset={runAsset}
            setErr={setAssetErr}
            onRenameSync={(oldName, newName) =>
              onChange({
                shots: shots.map((s) => ({
                  ...s,
                  scene: s.scene ? s.scene.split(oldName).join(newName) : s.scene,
                  dialogue: s.dialogue ? s.dialogue.split(oldName).join(newName) : s.dialogue,
                })),
              })
            }
            onPatchAsset={onPatchAsset}
            onGenerateAsset={onGenerateAsset}
            onUploadAsset={onUploadAsset}
            onPickAssetImage={onPickAssetImage}
            onUploadRef={onUploadRef}
            onAddAsset={onAddAsset}
            onDeleteAsset={onDeleteAsset}
          />
        )}
        {stage === 3 && (
          <ComposeList
            shots={shots}
            names={assetNames}
            busy={composeBusy}
            err={composeErr}
            onOpen={setPromptShotId}
            onCompose={(id) => void runCompose(id)}
          />
        )}
      </div>

      {/* 底栏 */}
      <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
        <div>
          {stage === 1 ? (
            <button
              onClick={addShot}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <Plus className="h-4 w-4" />
              添加镜头
            </button>
          ) : (
            <button
              onClick={() => onChange({ stage: (stage - 1) as 1 | 2 })}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <ChevronLeft className="h-4 w-4" />
              上一步
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          {/* 阶段2:一键并发生成所有缺图资产 */}
          {stage === 2 && missingAssets.length > 0 && (
            <>
              <span className="flex items-center gap-1 text-xs text-[oklch(0.7_0.15_60)]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {missingAssets.length} 个资产缺设定图
              </span>
              <button
                onClick={() => void batchGenerate()}
                disabled={assetBusy.size > 0}
                className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-accent disabled:opacity-50"
              >
                {assetBusy.size > 0 ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {assetBusy.size > 0 ? "生成中…" : "一键生成所有资产"}
              </button>
            </>
          )}
          {/* 阶段3:一键并发合成所有缺提示词的分镜 */}
          {stage === 3 && missingCompose.length > 0 && (
            <>
              <span className="flex items-center gap-1 text-xs text-[oklch(0.7_0.15_60)]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {missingCompose.length} 镜未合成
              </span>
              <button
                onClick={() => void batchCompose()}
                disabled={composeBusy.size > 0}
                className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-accent disabled:opacity-50"
              >
                {composeBusy.size > 0 ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {composeBusy.size > 0 ? "合成中…" : "一键合成全部"}
              </button>
            </>
          )}
          {stage < 3 ? (
            <button
              onClick={() => onChange({ stage: (stage + 1) as 2 | 3 })}
              className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
            >
              下一步:{stage === 1 ? "准备资产" : "合成提示词"}
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={onBatchVideo}
              disabled={!stageDone[3] || composeBusy.size > 0}
              title={stageDone[3] ? "在画布上拉出分镜视频组,逐镜或整组生成视频" : "全部分镜合成完毕后可用"}
              className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" />
              批量生视频
            </button>
          )}
        </div>
      </footer>

      {/* 单镜最终提示词编辑弹窗(阶段1 表格「查看提示词/待合成」+ 阶段3 卡片均可打开) */}
      {promptShot && (
        <ShotPromptModal
          shot={promptShot}
          names={assetNames}
          busy={composeBusy.has(promptShot.id)}
          err={composeErr}
          onClose={() => setPromptShotId(null)}
          onEdit={(patch) => editShot(promptShot.id, patch)}
          onCompose={(model) => void runCompose(promptShot.id, model)}
        />
      )}
    </div>,
    document.body,
  )
}

/* ── 阶段1:分镜表(每项可编辑) ── */
function ShotTable({
  shots,
  names,
  characters,
  onEdit,
  onDelete,
  onOpenPrompt,
}: {
  shots: Shot[]
  names: string[]
  characters: string[]
  onEdit: (shotId: string, patch: Partial<Shot>) => void
  onDelete: (shotId: string) => void
  onOpenPrompt: (shotId: string) => void
}) {
  const cols = ["镜号", "时长", "画面描述", "景别", "光影氛围", "对白·旁白", "音效", "运镜", "最终提示词", "操作"]
  const [edit, setEdit] = useState<{ shotId: string; field: EditField; rect: DOMRect } | null>(null)

  const openEdit = (e: React.MouseEvent, shotId: string, field: EditField) =>
    setEdit({ shotId, field, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })

  const editing = edit ? shots.find((s) => s.id === edit.shotId) : null

  // 单元格:点开编辑器;可 hover 提示
  const Cell = ({
    shotId,
    field,
    children,
    className,
  }: {
    shotId: string
    field: EditField
    children: React.ReactNode
    className?: string
  }) => (
    <td
      onClick={(e) => openEdit(e, shotId, field)}
      className={cn(
        "cursor-text border-b border-border px-3 py-3 align-top transition-colors hover:bg-vermilion/[0.03]",
        className,
      )}
    >
      {children}
    </td>
  )

  return (
    <>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-background">
          <tr className="text-left text-xs text-muted-foreground">
            {cols.map((c) => (
              <th key={c} className="border-b border-border px-3 py-2.5 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shots.map((s) => (
            <tr key={s.id} className="align-top">
              <td className="border-b border-border px-3 py-3 text-muted-foreground">{s.id}</td>
              <Cell shotId={s.id} field="duration" className="text-muted-foreground">
                {s.duration ? `${s.duration}s` : "—"}
              </Cell>
              <Cell shotId={s.id} field="scene" className="min-w-[280px] max-w-[340px] leading-relaxed text-ink">
                <Highlighted text={s.scene ?? ""} names={names} />
              </Cell>
              <Cell shotId={s.id} field="shotSize" className="text-muted-foreground">
                {s.shotSize || "—"}
              </Cell>
              <Cell shotId={s.id} field="mood" className="min-w-[140px] max-w-[180px] text-muted-foreground">
                {s.mood || "—"}
              </Cell>
              <Cell shotId={s.id} field="dialogue" className="min-w-[140px] max-w-[190px] whitespace-pre-wrap text-muted-foreground">
                {s.dialogue ? <Highlighted text={s.dialogue} names={names} /> : <span className="text-muted-foreground/40">—</span>}
              </Cell>
              <Cell shotId={s.id} field="sfx" className="min-w-[140px] max-w-[180px] text-muted-foreground">
                {s.sfx || "—"}
              </Cell>
              <Cell shotId={s.id} field="camera" className="min-w-[140px] max-w-[200px] text-muted-foreground">
                {s.camera || "—"}
              </Cell>
              <td className="border-b border-border px-3 py-3">
                {s.videoPrompt ? (
                  <button
                    onClick={() => onOpenPrompt(s.id)}
                    className="text-xs font-medium text-vermilion hover:underline"
                  >
                    查看提示词
                  </button>
                ) : (
                  <button
                    onClick={() => onOpenPrompt(s.id)}
                    className="flex items-center gap-1 text-xs text-[oklch(0.7_0.15_60)] hover:underline"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    待合成
                  </button>
                )}
              </td>
              <td className="border-b border-border px-3 py-3">
                <button
                  onClick={() => onDelete(s.id)}
                  title="删除镜头"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {edit && editing && (
        <CellPopover
          rect={edit.rect}
          field={edit.field}
          shot={editing}
          characters={characters}
          onSave={(patch) => {
            onEdit(edit.shotId, patch)
            setEdit(null)
          }}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  )
}

/* ── 单元格编辑弹窗(文本 / 数字 / 景别枚举 / 对白·旁白) ── */
function CellPopover({
  rect,
  field,
  shot,
  characters,
  onSave,
  onClose,
}: {
  rect: DOMRect
  field: EditField
  shot: Shot
  characters: string[]
  onSave: (patch: Partial<Shot>) => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const width = 360
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  const top = Math.min(rect.bottom + 6, window.innerHeight - 260)

  return (
    <>
      <div className="fixed inset-0 z-[60]" onClick={onClose} />
      <div
        className="fixed z-[61] rounded-xl border border-border bg-card p-3 shadow-lg"
        style={{ left, top, width }}
      >
        {field === "shotSize" ? (
          <EnumEditor value={shot.shotSize} onSave={(v) => onSave({ shotSize: v })} />
        ) : field === "duration" ? (
          <NumberEditor value={shot.duration} onSave={(v) => onSave({ duration: v })} />
        ) : field === "dialogue" ? (
          <DialogueEditor value={shot.dialogue ?? ""} characters={characters} onSave={(v) => onSave({ dialogue: v })} />
        ) : (
          <TextEditor
            label={FIELD_LABEL[field]}
            value={(shot[field] as string) ?? ""}
            onSave={(v) => onSave({ [field]: v } as Partial<Shot>)}
          />
        )}
      </div>
    </>
  )
}

const FIELD_LABEL: Record<EditField, string> = {
  duration: "时长",
  scene: "画面描述",
  shotSize: "景别",
  mood: "光影氛围",
  dialogue: "对白·旁白",
  sfx: "音效",
  camera: "运镜",
}

function TextEditor({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <textarea
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // 中文输入法回车是确认候选词
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(v.trim())
        }}
        rows={4}
        className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-ink outline-none focus:border-foreground"
      />
      <div className="flex justify-end">
        <button
          onClick={() => onSave(v.trim())}
          className="rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90"
        >
          保存
        </button>
      </div>
    </div>
  )
}

function NumberEditor({ value, onSave }: { value?: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value ?? 5))
  // Seedance 约束:单镜 4–15 秒
  const save = () => onSave(Math.min(15, Math.max(4, Math.round(Number(v) || 0))))
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">时长(秒,4–15)</span>
      <input
        autoFocus
        type="number"
        min={4}
        max={15}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // 中文输入法回车是确认候选词
          if (e.key === "Enter") save()
        }}
        className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-ink outline-none focus:border-foreground"
      />
      <div className="flex justify-end">
        <button onClick={save} className="rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90">
          保存
        </button>
      </div>
    </div>
  )
}

function EnumEditor({ value, onSave }: { value?: string; onSave: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">景别</span>
      <div className="grid grid-cols-3 gap-1.5">
        {SHOT_SIZES.map((s) => (
          <button
            key={s}
            onClick={() => onSave(s)}
            className={cn(
              "rounded-lg border px-2 py-1.5 text-xs transition-colors",
              s === value
                ? "border-foreground bg-accent text-ink"
                : "border-border text-muted-foreground hover:border-foreground/30 hover:text-ink",
            )}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}

/* 对白·旁白结构化编辑:字符串 ↔ 行(台词 role+text / 旁白 text) */
type DiaRow = { kind: "line" | "narration"; role: string; text: string }

function parseDialogue(s: string): DiaRow[] {
  if (!s?.trim()) return []
  return s
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map<DiaRow>((line) => {
      const nar = line.match(/^旁白[:：]\s*(.*)$/)
      if (nar) return { kind: "narration", role: "", text: nar[1] }
      const m = line.match(/^([^:：]{1,12})[:：]\s*(.*)$/)
      if (m) return { kind: "line", role: m[1], text: m[2] }
      return { kind: "narration", role: "", text: line }
    })
}

function serializeDialogue(rows: DiaRow[]): string {
  return rows
    .filter((r) => r.text.trim())
    .map((r) => (r.kind === "narration" ? `旁白:${r.text.trim()}` : `${r.role || "角色"}:${r.text.trim()}`))
    .join("\n")
}

function DialogueEditor({
  value,
  characters,
  onSave,
}: {
  value: string
  characters: string[]
  onSave: (v: string) => void
}) {
  const [rows, setRows] = useState<DiaRow[]>(() => parseDialogue(value))
  const setRow = (i: number, patch: Partial<DiaRow>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
  const remove = (i: number) => setRows((rs) => rs.filter((_, idx) => idx !== i))
  const add = (kind: DiaRow["kind"]) =>
    setRows((rs) => [...rs, { kind, role: kind === "line" ? characters[0] ?? "" : "", text: "" }])

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">对白 · 旁白</span>
      <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
        {rows.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground/60">暂无,点下方添加</p>}
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span
              className={cn(
                "shrink-0 rounded px-1.5 py-1 text-[10px] font-medium",
                r.kind === "line" ? "bg-vermilion/10 text-vermilion" : "bg-accent text-muted-foreground",
              )}
            >
              {r.kind === "line" ? "台词" : "旁白"}
            </span>
            {r.kind === "line" && (
              <select
                value={r.role}
                onChange={(e) => setRow(i, { role: e.target.value })}
                className="shrink-0 rounded-md border border-border bg-background px-1.5 py-1 text-xs text-ink outline-none"
              >
                {(characters.length ? characters : [r.role || "角色"]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {r.role && !characters.includes(r.role) && <option value={r.role}>{r.role}</option>}
              </select>
            )}
            <input
              value={r.text}
              onChange={(e) => setRow(i, { text: e.target.value })}
              placeholder={r.kind === "line" ? "台词内容" : "旁白内容"}
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-ink outline-none focus:border-foreground"
            />
            <button
              onClick={() => remove(i)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <div className="flex gap-1.5">
          <button
            onClick={() => add("line")}
            className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-ink"
          >
            <Plus className="h-3 w-3" />台词
          </button>
          <button
            onClick={() => add("narration")}
            className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-ink"
          >
            <Plus className="h-3 w-3" />旁白
          </button>
        </div>
        <button
          onClick={() => onSave(serializeDialogue(rows))}
          className="rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90"
        >
          保存
        </button>
      </div>
    </div>
  )
}

/* ── 阶段2:资产(人物/场景/道具)—— 卡片选中 → 抽屉(AI 生图 / 上传 / 编辑) ── */
function AssetGrid({
  projectId,
  assets,
  shots,
  busy,
  err,
  runAsset,
  setErr,
  onRenameSync,
  onPatchAsset,
  onGenerateAsset,
  onUploadAsset,
  onPickAssetImage,
  onUploadRef,
  onAddAsset,
  onDeleteAsset,
}: {
  projectId: string
  assets: ScriptAsset[]
  shots: Shot[]
  busy: Set<string>
  err: string | null
  runAsset: (id: string, fn: () => Promise<void>) => Promise<void>
  setErr: (msg: string | null) => void
  onRenameSync: (oldName: string, newName: string) => void
} & AssetActions) {
  const [editing, setEditing] = useState<string | null>(null)
  const [sync, setSync] = useState<{ oldName: string; newName: string; shots: Shot[] } | null>(null)
  const [menu, setMenu] = useState<{ asset: ScriptAsset; x: number; y: number } | null>(null)
  const [del, setDel] = useState<{ asset: ScriptAsset; refShots: Shot[] } | null>(null)
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingUpload = useRef<string | null>(null)

  // 保存资产改动;若改了名且有分镜引用旧名,弹「同步替换分镜文本」
  const saveAsset = (assetId: string, patch: Partial<ScriptAsset>) => {
    const oldName = assets.find((a) => a.id === assetId)?.name
    onPatchAsset(assetId, patch)
    const newName = patch.name
    if (oldName && newName && oldName !== newName) {
      const hit = shots.filter((s) => s.scene?.includes(oldName) || s.dialogue?.includes(oldName))
      if (hit.length) setSync({ oldName, newName, shots: hit })
    }
  }

  const add = async (kind: AssetKind) => setEditing(await onAddAsset(kind))
  const triggerReplace = (assetId: string) => {
    pendingUpload.current = assetId
    fileRef.current?.click()
  }
  const openDelete = (asset: ScriptAsset) =>
    setDel({
      asset,
      refShots: shots.filter((s) => s.scene?.includes(asset.name) || s.dialogue?.includes(asset.name)),
    })

  const editingAsset = assets.find((a) => a.id === editing) ?? null

  return (
    <div className="space-y-8 px-8 py-6">
      {err && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{err}</p>
      )}
      {KIND_ORDER.map((kind) => {
        const list = assets.filter((a) => a.kind === kind)
        return (
          <section key={kind}>
            <h3 className="mb-3 text-sm font-semibold tracking-tight text-ink">
              {KIND_LABEL[kind]}
              <span className="ml-2 text-xs font-normal text-muted-foreground">{list.length}</span>
            </h3>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {list.map((a) => (
                <AssetCard
                  key={a.id}
                  asset={a}
                  busy={busy.has(a.id)}
                  active={editing === a.id}
                  onClick={() => setEditing(a.id)}
                  onZoom={() => a.imageUrl && setZoom({ src: a.imageUrl, alt: a.name })}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ asset: a, x: e.clientX, y: e.clientY })
                  }}
                />
              ))}
              <AddAssetCard onClick={() => void add(kind)} />
            </div>
          </section>
        )
      })}

      {editingAsset && (
        <AssetDrawer
          key={editingAsset.id}
          asset={editingAsset}
          busy={busy.has(editingAsset.id)}
          onClose={() => setEditing(null)}
          onPatch={(p) => saveAsset(editingAsset.id, p)}
          onGenerate={(opts) => runAsset(editingAsset.id, () => onGenerateAsset(editingAsset.id, opts))}
          onUpload={(f) => runAsset(editingAsset.id, () => onUploadAsset(editingAsset.id, f))}
          onPickFromLibrary={(url) =>
            runAsset(editingAsset.id, () => onPickAssetImage(editingAsset.id, url))
          }
          projectId={projectId}
          onUploadRef={onUploadRef}
          onError={setErr}
        />
      )}

      {sync && (
        <RenameSyncModal
          oldName={sync.oldName}
          newName={sync.newName}
          shots={sync.shots}
          onCancel={() => setSync(null)}
          onConfirm={() => {
            onRenameSync(sync.oldName, sync.newName)
            setSync(null)
          }}
        />
      )}

      {/* 「替换图片」用的隐藏文件框 */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          const id = pendingUpload.current
          pendingUpload.current = null
          if (f && id) void runAsset(id, () => onUploadAsset(id, f))
          e.target.value = ""
        }}
      />

      {menu && (
        <AssetMenu
          asset={menu.asset}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onReplace={() => {
            triggerReplace(menu.asset.id)
            setMenu(null)
          }}
          onGenerate={() => {
            const a = menu.asset
            void runAsset(a.id, () => onGenerateAsset(a.id))
            setMenu(null)
          }}
          onClear={() => {
            onPatchAsset(menu.asset.id, { imageUrl: "" })
            setMenu(null)
          }}
          onEdit={() => {
            setEditing(menu.asset.id)
            setMenu(null)
          }}
          onDelete={() => {
            openDelete(menu.asset)
            setMenu(null)
          }}
        />
      )}

      {del && (
        <DeleteAssetModal
          asset={del.asset}
          refShots={del.refShots}
          onCancel={() => setDel(null)}
          onConfirm={(scrub) => {
            if (scrub) onRenameSync(del.asset.name, "")
            void onDeleteAsset(del.asset.id)
            setDel(null)
          }}
        />
      )}

      {zoom && <Lightbox src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
    </div>
  )
}

/* 资产右键菜单 */
function AssetMenu({
  asset,
  x,
  y,
  onClose,
  onReplace,
  onGenerate,
  onClear,
  onEdit,
  onDelete,
}: {
  asset: ScriptAsset
  x: number
  y: number
  onClose: () => void
  onReplace: () => void
  onGenerate: () => void
  onClear: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const label = KIND_LABEL[asset.kind]
  const items = [
    { label: "替换图片", onClick: onReplace },
    { label: `AI 生${label}`, onClick: onGenerate },
    { label: "编辑", onClick: onEdit },
    ...(asset.imageUrl ? [{ label: "清除图片", onClick: onClear }] : []),
  ]
  const left = Math.min(x, window.innerWidth - 200)
  const top = Math.min(y, window.innerHeight - 260)
  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[75]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault()
          onClose()
        }}
      />
      <div className="fixed z-[76] min-w-[180px] rounded-xl border border-border bg-card p-1.5 shadow-xl" style={{ left, top }}>
        {items.map((it) => (
          <button
            key={it.label}
            onClick={it.onClick}
            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
          >
            {it.label}
          </button>
        ))}
        <div className="my-1 h-px bg-border" />
        <button
          onClick={onDelete}
          className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
        >
          删除
        </button>
      </div>
    </>,
    document.body,
  )
}

/* 删除资产确认(被分镜引用时提供处理方式,参考图2) */
function DeleteAssetModal({
  asset,
  refShots,
  onCancel,
  onConfirm,
}: {
  asset: ScriptAsset
  refShots: Shot[]
  onCancel: () => void
  onConfirm: (scrub: boolean) => void
}) {
  const [scrub, setScrub] = useState(false)
  const label = KIND_LABEL[asset.kind]
  const referenced = refShots.length > 0
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-foreground/20 p-4" onClick={onCancel}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl">
        <h3 className="text-base font-semibold text-ink">删除资产</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {referenced ? (
            <>
              资产「<span className="text-ink">{asset.name}</span>」({label})在 {refShots.length} 个分镜里被引用。删除前请选择如何处理分镜里的文字:
            </>
          ) : (
            <>
              确认删除资产「<span className="text-ink">{asset.name}</span>」({label})?
            </>
          )}
        </p>
        {referenced && (
          <div className="mt-4 space-y-2">
            <DeleteOption
              selected={!scrub}
              onClick={() => setScrub(false)}
              title="仅删除资产,保留分镜中的文字"
              desc="分镜里的名称 / 描述 / 台词文字保持原样"
            />
            <DeleteOption
              selected={scrub}
              onClick={() => setScrub(true)}
              title={`同时从分镜文字中移除「${asset.name}」`}
              desc="把画面描述 / 对白里的该名称删掉,保留其余文字"
            />
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-ink"
          >
            取消
          </button>
          <button
            onClick={() => onConfirm(referenced ? scrub : false)}
            className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90"
          >
            删除
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function DeleteOption({
  selected,
  onClick,
  title,
  desc,
}: {
  selected: boolean
  onClick: () => void
  title: string
  desc: string
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "block w-full rounded-xl border px-4 py-3 text-left transition-colors",
        selected ? "border-destructive ring-1 ring-destructive/20" : "border-border hover:border-foreground/30",
      )}
    >
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
    </button>
  )
}

/* 新增资产卡(虚线 +新增) */
function AddAssetCard({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex aspect-video flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border text-muted-foreground transition-colors hover:border-foreground/30 hover:text-ink"
    >
      <Plus className="h-6 w-6" />
      <span className="text-xs">新增</span>
    </button>
  )
}

/* 改名 → 同步替换分镜文本弹窗(参考图2) */
function RenameSyncModal({
  oldName,
  newName,
  shots,
  onCancel,
  onConfirm,
}: {
  oldName: string
  newName: string
  shots: Shot[]
  onCancel: () => void
  onConfirm: () => void
}) {
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-foreground/20 p-4" onClick={onCancel}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">同步替换分镜文本?</span>
          <button
            onClick={onCancel}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <p className="mb-3 text-xs text-muted-foreground">检测到以下分镜文本命中了旧名称:</p>
          <div className="space-y-2.5">
            {shots.map((s) => {
              const field = s.scene?.includes(oldName) ? s.scene : s.dialogue?.includes(oldName) ? s.dialogue : ""
              return (
                <div key={s.id} className="rounded-lg border border-border bg-background p-3 text-sm leading-relaxed text-ink">
                  <NameDiff text={field ?? ""} oldName={oldName} newName={newName} />
                </div>
              )
            })}
          </div>
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            onClick={onCancel}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-ink"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90"
          >
            同步替换并保存
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

/* 旧名(红删除线)→ 新名(蓝)的行内 diff */
function NameDiff({ text, oldName, newName }: { text: string; oldName: string; newName: string }) {
  const parts = text.split(oldName)
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < parts.length - 1 && (
            <>
              <span className="rounded bg-destructive/10 px-0.5 text-destructive line-through">{oldName}</span>{" "}
              <span className="rounded bg-vermilion/10 px-0.5 text-vermilion">{newName}</span>
            </>
          )}
        </Fragment>
      ))}
    </>
  )
}

/* 卡片:整卡可点选 → 展开抽屉;hover 高亮 + 小手;无图显骨架 */
function AssetCard({
  asset,
  busy,
  active,
  onClick,
  onContextMenu,
  onZoom,
}: {
  asset: ScriptAsset
  busy: boolean
  active: boolean
  onClick: () => void
  onContextMenu: (e: React.MouseEvent) => void
  onZoom: () => void
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClick()}
      onContextMenu={onContextMenu}
      className={cn(
        "group block cursor-pointer overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-all",
        active
          ? "border-foreground ring-2 ring-foreground/15"
          : "border-border hover:border-foreground/30 hover:shadow-md hover:ring-1 hover:ring-foreground/10",
      )}
    >
      <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-background">
        {busy ? (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-vermilion" />
            <span className="text-xs">生成中…</span>
          </div>
        ) : asset.imageUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={asset.imageUrl}
              alt={asset.name}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            />
            {/* 悬停放大镜:直接看大图,不进抽屉 */}
            <button
              onClick={(e) => {
                e.stopPropagation()
                onZoom()
              }}
              title="查看大图"
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-foreground/40 text-paper opacity-0 backdrop-blur-sm transition-opacity hover:bg-foreground/60 group-hover:opacity-100"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </>
        ) : (
          // 骨架态
          <div className="flex w-full flex-col items-center gap-3 px-6">
            <ImageIcon className="h-6 w-6 text-muted-foreground/30" />
            <div className="w-full space-y-1.5">
              <div className="h-2 w-3/4 rounded bg-muted" />
              <div className="h-2 w-full rounded bg-muted" />
              <div className="h-2 w-1/2 rounded bg-muted" />
            </div>
          </div>
        )}
      </div>
      <div className="p-3">
        <p className="truncate text-sm font-medium text-ink">{asset.name}</p>
        {asset.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{asset.description}</p>}
      </div>
    </div>
  )
}

/* 编辑抽屉:形象(生成/上传)+ 模型(组件下拉)+ 参考图(img2img)+ 名称 + 生图提示词 */
function AssetDrawer({
  projectId,
  asset,
  busy,
  onClose,
  onPatch,
  onGenerate,
  onUpload,
  onPickFromLibrary,
  onUploadRef,
  onError,
}: {
  projectId: string
  asset: ScriptAsset
  busy: boolean
  onClose: () => void
  onPatch: (patch: Partial<ScriptAsset>) => void
  onGenerate: (opts: { model?: string; prompt?: string; refImages?: string[] }) => void
  onUpload: (f: File) => void
  onPickFromLibrary: (url: string) => void
  onUploadRef: (f: File) => Promise<string>
  onError: (msg: string) => void
}) {
  const [name, setName] = useState(asset.name)
  const [zoom, setZoom] = useState(false)
  const [prompt, setPrompt] = useState(asset.imagePrompt ?? "")
  const [model, setModel] = useState(IMAGE_MODELS[0]?.value)
  const [refs, setRefs] = useState<string[]>([])
  const [refBusy, setRefBusy] = useState(false)
  const [library, setLibrary] = useState(false)
  const dirty = name !== asset.name || prompt !== (asset.imagePrompt ?? "")

  const addRef = async (f: File) => {
    setRefBusy(true)
    try {
      const url = await onUploadRef(f)
      setRefs((r) => [...r, url])
    } catch (e) {
      onError(e instanceof Error ? e.message : "参考图上传失败")
    } finally {
      setRefBusy(false)
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[54]" onClick={onClose} />
      <aside className="fixed right-0 top-0 z-[55] flex h-full w-[460px] max-w-[92vw] flex-col border-l border-border bg-card shadow-xl">
        <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <span className="text-sm font-medium text-ink">编辑{KIND_LABEL[asset.kind]}</span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-auto px-5 py-4">
          {/* 形象 */}
          <div>
            <p className="mb-2 text-xs text-muted-foreground">{KIND_LABEL[asset.kind]}形象</p>
            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-border bg-background">
              {busy ? (
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin text-vermilion" />
                  <span className="text-xs">生成中…</span>
                </div>
              ) : asset.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={asset.imageUrl}
                  alt={asset.name}
                  onClick={() => setZoom(true)}
                  className="h-full w-full cursor-zoom-in object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-muted-foreground/40">
                  <ImageIcon className="h-7 w-7" />
                  <span className="text-xs">暂无图,填提示词后生成或上传</span>
                </div>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={() => onGenerate({ model, prompt, refImages: refs })}
                disabled={busy}
                className="flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {asset.imageUrl ? "重新生成" : "生成图片"}
              </button>
              <Dropdown value={model} options={IMAGE_MODELS} disabled={busy} onChange={setModel} />
              <button
                onClick={() => setLibrary(true)}
                disabled={busy}
                className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-40"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                资产库
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink">
                <Upload className="h-3.5 w-3.5" />
                上传
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) onUpload(f)
                    e.target.value = ""
                  }}
                />
              </label>
            </div>
          </div>

          {/* 参考图(img2img,可选) */}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">参考图(可选,锁形象)</p>
            <div className="flex flex-wrap gap-2">
              {refs.map((u, i) => (
                <div key={i} className="relative h-16 w-16 overflow-hidden rounded-lg border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="参考图" className="h-full w-full object-cover" />
                  <button
                    onClick={() => setRefs((r) => r.filter((_, j) => j !== i))}
                    className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded bg-background/80 text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <label className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-muted-foreground transition-colors hover:border-foreground/30 hover:text-ink">
                {refBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="text-[10px]">参考图</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void addRef(f)
                    e.target.value = ""
                  }}
                />
              </label>
            </div>
          </div>

          {/* 名称 */}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">{KIND_LABEL[asset.kind]}名称</p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none focus:border-foreground"
            />
          </div>

          {/* 生图提示词 */}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">生图提示词</p>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={12}
              placeholder="用于 AI 生成该资产设定图的提示词"
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-relaxed text-ink outline-none focus:border-foreground"
            />
            {asset.description && (
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground/70">简述:{asset.description}</p>
            )}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            onClick={() => onPatch({ name: name.trim() || asset.name, imagePrompt: prompt })}
            disabled={!dirty}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            保存
          </button>
        </footer>
      </aside>

      {zoom && asset.imageUrl && (
        <Lightbox src={asset.imageUrl} alt={asset.name} onClose={() => setZoom(false)} />
      )}

      {library && (
        <AssetLibrary
          projectId={projectId}
          onClose={() => setLibrary(false)}
          onAdd={() => {}} // pick 模式下走不到
          pick={{ kinds: ["image"], label: "用它", onPick: onPickFromLibrary }}
        />
      )}
    </>
  )
}

/* 图片放大查看(点击抽屉里的形象图) */
function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-foreground/80 p-6" onClick={onClose}>
      <button
        onClick={onClose}
        className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-lg text-paper transition-colors hover:bg-paper/10"
      >
        <X className="h-5 w-5" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="max-h-full max-w-full cursor-zoom-out rounded-lg object-contain shadow-2xl" />
    </div>,
    document.body,
  )
}

/* ── 阶段3:合成提示词(每镜:分镜图提示词 + 视频运动提示词;点卡片打开编辑弹窗) ── */
function ComposeList({
  shots,
  names,
  busy,
  err,
  onOpen,
  onCompose,
}: {
  shots: Shot[]
  names: string[]
  busy: Set<string>
  err: string | null
  onOpen: (shotId: string) => void
  onCompose: (shotId: string) => void
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-3 px-6 py-6">
      {err && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{err}</p>
      )}
      {shots.map((s) => {
        const isBusy = busy.has(s.id)
        return (
          <div
            key={s.id}
            onClick={() => onOpen(s.id)}
            className="cursor-pointer rounded-xl border border-border bg-card p-4 shadow-sm transition-all hover:border-foreground/30 hover:shadow-md"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink">{s.id}</span>
              <span className="text-xs text-muted-foreground">
                {s.duration ? `${s.duration}s` : ""} · {s.shotSize || ""}
              </span>
              <span className="ml-auto">
                {isBusy ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-vermilion" />
                    合成中…
                  </span>
                ) : s.videoPrompt ? (
                  <span className="flex items-center gap-1 text-xs text-sage">
                    <Check className="h-3.5 w-3.5" />
                    已合成
                  </span>
                ) : (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onCompose(s.id)
                    }}
                    className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-ink"
                  >
                    <Sparkles className="h-3 w-3" />
                    合成
                  </button>
                )}
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink">
              <Highlighted text={s.scene ?? ""} names={names} />
            </p>
            {s.imagePrompt && (
              <div className="mt-3 rounded-lg border border-border bg-background p-3">
                <p className="mb-1 text-[11px] text-muted-foreground">分镜图提示词</p>
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{s.imagePrompt}</p>
              </div>
            )}
            {s.videoPrompt && (
              <div className="mt-2 rounded-lg border border-border bg-background p-3">
                <p className="mb-1 text-[11px] text-muted-foreground">视频运动提示词</p>
                <p className="line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{s.videoPrompt}</p>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ── 单镜最终提示词编辑弹窗(对齐 LibTV:分镜提示词 + 视频运动提示词,可编辑 + 重新合成) ── */
function ShotPromptModal({
  shot,
  names,
  busy,
  err,
  onClose,
  onEdit,
  onCompose,
}: {
  shot: Shot
  names: string[]
  busy: boolean
  err: string | null
  onClose: () => void
  onEdit: (patch: Partial<Shot>) => void
  onCompose: (model?: string) => void
}) {
  const [img, setImg] = useState(shot.imagePrompt ?? "")
  const [vid, setVid] = useState(shot.videoPrompt ?? "")
  const [model, setModel] = useState<string | undefined>(COMPOSE_MODELS[0]?.value)

  // 合成完成(props 变化)→ 同步进本地编辑框(渲染期调整状态,React 官方模式)
  const [prevImg, setPrevImg] = useState(shot.imagePrompt ?? "")
  const [prevVid, setPrevVid] = useState(shot.videoPrompt ?? "")
  if ((shot.imagePrompt ?? "") !== prevImg) {
    setPrevImg(shot.imagePrompt ?? "")
    setImg(shot.imagePrompt ?? "")
  }
  if ((shot.videoPrompt ?? "") !== prevVid) {
    setPrevVid(shot.videoPrompt ?? "")
    setVid(shot.videoPrompt ?? "")
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">第 {shot.id} 镜:最终提示词</span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
          {err && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{err}</p>
          )}
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-sm font-medium text-ink">分镜图提示词</span>
              {shot.imagePrompt && <span className="text-[11px] text-sage">已生成 · 自动保存</span>}
            </div>
            <HighlightArea
              value={img}
              names={names}
              onChange={setImg}
              onBlur={() => img !== (shot.imagePrompt ?? "") && onEdit({ imagePrompt: img })}
              rows={6}
              placeholder="用于生成该镜头首帧画面的提示词(合成后出现,可编辑)"
              className="rounded-lg border border-border bg-background focus-within:border-foreground"
            />
          </div>
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-sm font-medium text-ink">视频运动提示词</span>
              {shot.videoPrompt && <span className="text-[11px] text-sage">已生成 · 自动保存</span>}
            </div>
            <HighlightArea
              value={vid}
              names={names}
              onChange={setVid}
              onBlur={() => vid !== (shot.videoPrompt ?? "") && onEdit({ videoPrompt: vid })}
              rows={14}
              placeholder="出场角色/背景场景 + 参考图使用规则 + 按时间分段的运动描述(合成后出现,可编辑)"
              className="rounded-lg border border-border bg-background focus-within:border-foreground"
            />
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
          <Dropdown value={model} options={COMPOSE_MODELS} disabled={busy} onChange={setModel} />
          <button
            onClick={() => onCompose(model)}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? "合成中…" : shot.videoPrompt ? "重新合成提示词" : "合成提示词"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
