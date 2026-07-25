"use client"

// 脚本三段式工作台(全屏面板,对齐参考图3的布局):
//   ① 确认镜头(分镜表,每项可编辑)  ② 准备资产(人物/场景/道具)  ③ 合成提示词
// 逐段确认推进(← 上一步 / → 下一步)。人物·场景·道具在画面描述里高亮。
// 数据来自 data(脚本节点提交后由 AI 生成);编辑经 onChange({shots|assets|stage}) 落库。
// 待接:资产逐个生成图(阶段2)、最终提示词合成(阶段3)、批量生视频——现均为占位。

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { ArrowRight, Check, ChevronLeft, Loader2, Plus, Sparkles, Trash2, Upload, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { modelOptions } from "@/lib/ai/model-registry"
import { SHOT_SIZES, type AssetKind, type ScriptAsset, type ScriptData, type Shot } from "@/lib/script/types"

// 生图模型选项:当前注册表只启用 gpt-image-2(其余在 model-registry 里注释掉);
// 取消注释即自动多出选项。
const IMAGE_MODELS = modelOptions("image")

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

export function ScriptWorkbench({
  data,
  onClose,
  onChange,
  onPatchAsset,
  onGenerateAsset,
  onUploadAsset,
}: {
  data: ScriptData
  onClose: () => void
  onChange: (patch: Partial<ScriptData>) => void
  onPatchAsset: (assetId: string, patch: Partial<ScriptAsset>) => void
  onGenerateAsset: (assetId: string, model?: string) => Promise<void>
  onUploadAsset: (assetId: string, file: File) => Promise<void>
}) {
  const stage = data.stage ?? 1
  const shots = data.shots ?? []
  const assets = data.assets ?? []
  const assetNames = assets.map((a) => a.name)
  const characterNames = assets.filter((a) => a.kind === "character").map((a) => a.name)
  const generated = assets.filter((a) => a.imageUrl).length
  const composed = shots.filter((s) => s.prompt).length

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
        ? `${generated}/${assets.length} 已生成`
        : `${composed}/${shots.length} 已合成`

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {/* 顶栏:步骤条 + 进度 + 关闭 */}
      <header className="flex shrink-0 items-center gap-4 border-b border-border px-5 py-3">
        <nav className="mx-auto flex items-center">
          {STAGES.map((s, i) => {
            const active = s.n === stage
            const done = s.n < stage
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
                      active
                        ? "bg-ink text-paper"
                        : done
                          ? "bg-vermilion text-paper"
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
          />
        )}
        {stage === 2 && (
          <AssetGrid
            assets={assets}
            onPatchAsset={onPatchAsset}
            onGenerateAsset={onGenerateAsset}
            onUploadAsset={onUploadAsset}
          />
        )}
        {stage === 3 && <PromptList shots={shots} names={assetNames} />}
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
            disabled
            className="flex cursor-not-allowed items-center gap-2 rounded-full bg-ink/40 px-4 py-2 text-sm font-medium text-paper"
            title="即将开放"
          >
            <Sparkles className="h-4 w-4" />
            批量生视频
          </button>
        )}
      </footer>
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
}: {
  shots: Shot[]
  names: string[]
  characters: string[]
  onEdit: (shotId: string, patch: Partial<Shot>) => void
  onDelete: (shotId: string) => void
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
                {s.prompt ? (
                  <button className="text-xs font-medium text-vermilion hover:underline">查看提示词</button>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-[oklch(0.7_0.15_60)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    待更新
                  </span>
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
  const save = () => onSave(Math.max(1, Math.round(Number(v) || 0)))
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">时长(秒)</span>
      <input
        autoFocus
        type="number"
        min={1}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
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

/* ── 阶段2:资产(人物/场景/道具)—— AI 生图 / 上传 / 编辑 ── */
function AssetGrid({
  assets,
  onPatchAsset,
  onGenerateAsset,
  onUploadAsset,
}: {
  assets: ScriptAsset[]
  onPatchAsset: (assetId: string, patch: Partial<ScriptAsset>) => void
  onGenerateAsset: (assetId: string, model?: string) => Promise<void>
  onUploadAsset: (assetId: string, file: File) => Promise<void>
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const [model, setModel] = useState(IMAGE_MODELS[0]?.value)

  const run = async (id: string, fn: () => Promise<void>) => {
    setErr(null)
    setBusy((prev) => new Set(prev).add(id))
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "操作失败")
    } finally {
      setBusy((prev) => {
        const n = new Set(prev)
        n.delete(id)
        return n
      })
    }
  }
  const gen = (id: string) => run(id, () => onGenerateAsset(id, model))
  const upload = (id: string, f: File) => run(id, () => onUploadAsset(id, f))

  const editingAsset = assets.find((a) => a.id === editing) ?? null

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-6">
      {err && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{err}</p>
      )}
      {KIND_ORDER.map((kind) => {
        const list = assets.filter((a) => a.kind === kind)
        if (list.length === 0) return null
        return (
          <section key={kind}>
            <h3 className="mb-3 text-sm font-semibold tracking-tight text-ink">
              {KIND_LABEL[kind]}
              <span className="ml-2 text-xs font-normal text-muted-foreground">{list.length}</span>
            </h3>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((a) => (
                <AssetCard
                  key={a.id}
                  asset={a}
                  busy={busy.has(a.id)}
                  onGenerate={() => gen(a.id)}
                  onUpload={(f) => upload(a.id, f)}
                  onEdit={() => setEditing(a.id)}
                />
              ))}
            </div>
          </section>
        )
      })}

      {editingAsset && (
        <AssetDrawer
          key={editingAsset.id}
          asset={editingAsset}
          busy={busy.has(editingAsset.id)}
          model={model}
          onModelChange={setModel}
          onClose={() => setEditing(null)}
          onPatch={(p) => onPatchAsset(editingAsset.id, p)}
          onGenerate={() => gen(editingAsset.id)}
          onUpload={(f) => upload(editingAsset.id, f)}
        />
      )}
    </div>
  )
}

function AssetCard({
  asset,
  busy,
  onGenerate,
  onUpload,
  onEdit,
}: {
  asset: ScriptAsset
  busy: boolean
  onGenerate: () => void
  onUpload: (f: File) => void
  onEdit: () => void
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
      <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-background">
        {busy ? (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-vermilion" />
            <span className="text-xs">生成中…</span>
          </div>
        ) : asset.imageUrl ? (
          <button onClick={onEdit} className="h-full w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset.imageUrl} alt={asset.name} className="h-full w-full object-cover" />
          </button>
        ) : (
          <button onClick={onGenerate} className="flex flex-col items-center gap-1.5 text-muted-foreground transition-colors hover:text-ink">
            <Sparkles className="h-5 w-5" />
            <span className="text-xs">生成图片</span>
          </button>
        )}
      </div>
      <div className="p-3">
        <button onClick={onEdit} className="block w-full text-left">
          <p className="truncate text-sm font-medium text-ink">{asset.name}</p>
          {asset.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{asset.description}</p>}
        </button>
        <div className="mt-2 flex items-center gap-1">
          <button
            onClick={onGenerate}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-ink disabled:opacity-40"
          >
            <Sparkles className="h-3 w-3" />
            {asset.imageUrl ? "重新生成" : "生成"}
          </button>
          <label className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-ink">
            <Upload className="h-3 w-3" />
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
    </div>
  )
}

function AssetDrawer({
  asset,
  busy,
  model,
  onModelChange,
  onClose,
  onPatch,
  onGenerate,
  onUpload,
}: {
  asset: ScriptAsset
  busy: boolean
  model?: string
  onModelChange: (v: string) => void
  onClose: () => void
  onPatch: (patch: Partial<ScriptAsset>) => void
  onGenerate: () => void
  onUpload: (f: File) => void
}) {
  const [name, setName] = useState(asset.name)
  const [prompt, setPrompt] = useState(asset.imagePrompt ?? "")
  const dirty = name !== asset.name || prompt !== (asset.imagePrompt ?? "")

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
                <img src={asset.imageUrl} alt={asset.name} className="h-full w-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground/60">暂无图,点下方生成或上传</span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={onGenerate}
                disabled={busy}
                className="flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {asset.imageUrl ? "重新生成" : "生成图片"}
              </button>
              {/* 生图模型(目前仅 gpt-image-2) */}
              <select
                value={model}
                onChange={(e) => onModelChange(e.target.value)}
                disabled={busy}
                title="生图模型"
                className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-muted-foreground outline-none focus:border-foreground disabled:opacity-40"
              >
                {IMAGE_MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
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
    </>
  )
}

/* ── 阶段3:合成提示词 ── */
function PromptList({ shots, names }: { shots: Shot[]; names: string[] }) {
  return (
    <div className="mx-auto max-w-4xl space-y-3 px-6 py-6">
      {shots.map((s) => (
        <div key={s.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink">{s.id}</span>
            <span className="text-xs text-muted-foreground">{s.duration ? `${s.duration}s` : ""} · {s.shotSize || ""}</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-ink">
            <Highlighted text={s.scene ?? ""} names={names} />
          </p>
          <div className="mt-3 rounded-lg border border-border bg-background p-3">
            {s.prompt ? (
              <p className="font-mono text-xs leading-relaxed text-muted-foreground">{s.prompt}</p>
            ) : (
              <p className="flex items-center gap-1.5 text-xs text-[oklch(0.7_0.15_60)]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                待合成最终提示词
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
