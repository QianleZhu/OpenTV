"use client"

// 内容库:项目内共享产物(小说/角色/产品线/分镜…)的 列表 → 查看 → 编辑。
// 面向不懂技术的创作者:新建先选「模板」(预置结构),再进友好表单填内容;
// 界面上不出现 JSON / schema / kind 字样。底层仍是 结构(schema)+ 内容(data),
// 工作流「内容输入」节点照旧按路径消费。查看走通用渲染(不再按 kind 专属)。

import { useState } from "react"
import {
  ArrowLeft,
  BookText,
  Clapperboard,
  Film,
  FilePlus,
  FileText,
  FileStack,
  type LucideIcon,
  Loader2,
  Megaphone,
  Package,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react"
import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"
import { CONTENT_TEMPLATES, getTemplate, type ContentTemplate } from "@/lib/content/templates"
import { SchemaFieldsEditor } from "./schema-fields-editor"
import { SchemaDataForm } from "./schema-data-form"
import { ContentView } from "./content-view"
import { CompiledPromptPreview } from "./compiled-prompt-preview"
import { ContentTemplatePicker } from "./content-template-picker"
import { useConfirm } from "@/components/ui/confirm-dialog"

type ContentItem = { id: string; name: string; kind: string | null; updatedAt: string }

type Full = {
  id: string
  name: string
  kind: string | null
  description: string | null
  schema: SchemaFieldRow[]
  data: unknown
}

type Draft = {
  id?: string
  name: string
  kind: string
  description: string
  schema: SchemaFieldRow[]
  data: Record<string, unknown>
}

// 模板图标键 → lucide 图标(与选择器同一套;列表卡片用)
const TPL_ICON: Record<string, LucideIcon> = {
  book: BookText,
  users: Users,
  package: Package,
  clapperboard: Clapperboard,
  film: Film,
  megaphone: Megaphone,
  "file-plus": FilePlus,
}

const inputCls =
  "w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

export function ContentLibrary({
  projectId,
  initialItems,
}: {
  projectId: string
  initialItems: ContentItem[]
}) {
  const [items, setItems] = useState<ContentItem[]>(initialItems)
  const [view, setView] = useState<Full | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [picking, setPicking] = useState(false) // 选模板界面
  const [advanced, setAdvanced] = useState(false) // 展开「调整结构」高级区
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  
  const { confirm, dialog } = useConfirm()

  const base = `/api/projects/${projectId}/content`

  async function refresh() {
    const res = await fetch(base)
    if (res.ok) setItems(((await res.json()) as { items: ContentItem[] }).items)
  }

  async function openView(id: string) {
    setError(null)
    const res = await fetch(`${base}/${id}`)
    if (!res.ok) return setError("加载失败")
    const { item } = (await res.json()) as { item: Full }
    setDraft(null)
    setPicking(false)
    setView(item)
  }

  function pickTemplate(template: ContentTemplate) {
    setError(null)
    setPicking(false)
    setView(null)
    // blank 不记 kind(纯自定义);其它模板把 id 记为 kind 作来源标识
    setAdvanced(template.schema.length === 0)
    setDraft({
      name: "",
      kind: template.id === "blank" ? "" : template.id,
      description: "",
      schema: template.schema,
      data: {},
    })
  }

  function startEdit(full: Full) {
    setView(null)
    setPicking(false)
    setAdvanced(full.schema.length === 0)
    setDraft({
      id: full.id,
      name: full.name,
      kind: full.kind ?? "",
      description: full.description ?? "",
      schema: full.schema,
      data: asObject(full.data),
    })
  }

  async function save() {
    if (!draft) return
    if (!draft.name.trim()) return setError("请给它起个名字")
    setBusy(true)
    setError(null)
    try {
      const body = JSON.stringify({
        name: draft.name.trim(),
        // 送 null 而非 undefined,清空后才会真正抹掉旧值
        kind: draft.kind.trim() || null,
        description: draft.description.trim() || null,
        schema: draft.schema,
        data: draft.data,
      })
      const res = draft.id
        ? await fetch(`${base}/${draft.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body })
        : await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body })
      if (!res.ok) {
        setError(((await res.json()) as { error?: string }).error ?? "保存失败")
        return
      }
      await refresh()
      setDraft(null)
    } catch {
      setError("网络异常,请重试")
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const ok = await confirm({
      title: "确定删除此内容？",
      message: "软删除,需要时可重建",
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`${base}/${id}`, { method: "DELETE" })
      if (res.ok) {
        await refresh()
        setView(null)
        setDraft(null)
      }
    } finally {
      setBusy(false)
    }
  }

  /* ---------------- 选模板 ---------------- */
  if (picking) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <ContentTemplatePicker
          templates={CONTENT_TEMPLATES}
          onPick={pickTemplate}
          onCancel={() => setPicking(false)}
        />
        {dialog}
      </div>
    )
  }

  /* ---------------- 编辑 ---------------- */
  if (draft) {
    const tpl = getTemplate(draft.kind)
    const hasFields = draft.schema.some((f) => f.key.trim())
    return (
      <div className="mx-auto max-w-2xl px-6 py-8">
        <button
          onClick={() => setDraft(null)}
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回
        </button>
        <h2 className="mb-5 font-heading text-lg font-semibold tracking-tight text-ink">
          {draft.id ? "编辑" : tpl ? `新建 · ${tpl.name}` : "新建内容"}
        </h2>

        <div className="flex flex-col gap-5">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">名称</span>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="给它起个名字,如《赤壁夜火》/ 夏日饮料线"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              一句话说明 <span className="font-normal text-muted-foreground">(可空)</span>
            </span>
            <input
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="方便日后一眼认出它"
              className={inputCls}
            />
          </label>

          {/* 内容:按模板结构的友好表单 */}
          {hasFields ? (
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink">内容</span>
              <SchemaDataForm
                schema={draft.schema}
                value={draft.data}
                onChange={(data) => setDraft({ ...draft, data })}
              />
            </div>
          ) : (
            !advanced && (
              <p className="rounded-md border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">
                展开下面的「调整结构」,先决定内容由哪些部分组成,这里就能填了
              </p>
            )
          )}

          {/* 高级:调整结构(创作者一般用不到) */}
          <div className="rounded-lg border border-border bg-card">
            <button
              onClick={() => setAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] text-muted-foreground transition-colors hover:text-ink"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                调整结构(高级)
              </span>
              <span className="text-[11px]">{advanced ? "收起" : "展开"}</span>
            </button>
            {advanced && (
              <div className="border-t border-border p-3.5">
                <p className="mb-2 text-[11px] text-muted-foreground">
                  决定内容由哪些「部分」组成(如标题、正文、章节列表);普通创作直接用模板即可。
                </p>
                <SchemaFieldsEditor
                  rows={draft.schema}
                  onChange={(schema) => setDraft({ ...draft, schema })}
                />
              </div>
            )}
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存
            </button>
            {draft.id && (
              <button
                onClick={() => remove(draft.id!)}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </button>
            )}
          </div>
        </div>
        {dialog}
      </div>
    )
  }

  /* ---------------- 查看 ---------------- */
  if (view) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <button
          onClick={() => setView(null)}
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回内容库
        </button>
        <div className="mb-6 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-heading text-2xl font-semibold tracking-tight text-ink">{view.name}</h2>
            {view.description && <p className="mt-1.5 text-sm text-muted-foreground">{view.description}</p>}
          </div>
          <button
            onClick={() => startEdit(view)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3.5 py-2 text-sm text-ink shadow-sm transition-colors hover:border-foreground/20"
          >
            <Pencil className="h-3.5 w-3.5" />
            编辑
          </button>
        </div>
        <ContentView schema={view.schema} data={view.data} />
        <CompiledPromptPreview data={view.data} />
        {dialog}
      </div>
    )
  }

  /* ---------------- 列表 ---------------- */
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-2xl font-semibold tracking-tight text-ink">内容库</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            你的小说、角色、产品线…集中在这里,工作流可以直接取用。
          </p>
        </div>
        <button
          onClick={() => {
            setError(null)
            setPicking(true)
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          新建
        </button>
      </div>

      {error && <p className="mb-3 text-xs text-destructive">{error}</p>}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <FileStack className="h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">还没有内容。点「新建」,从一个模板开始。</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => {
            const tpl = getTemplate(item.kind)
            const Icon = (tpl && TPL_ICON[tpl.icon]) || FileText
            return (
              <div
                key={item.id}
                className="group relative flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5 shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
              >
                <button
                  onClick={() => openView(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:text-ink">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{item.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {tpl ? tpl.name : "自定义"} · {item.updatedAt}
                    </span>
                  </span>
                </button>
                <button
                  onClick={() => remove(item.id)}
                  disabled={busy}
                  title="删除"
                  aria-label="删除"
                  className="shrink-0 rounded-md p-1.5 text-muted-foreground/50 opacity-0 transition-all hover:bg-accent hover:text-destructive group-hover:opacity-100 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {dialog}
    </div>
  )
}
