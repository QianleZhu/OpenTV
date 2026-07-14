"use client"

// 内容库:项目内共享产物(小说/剧本/知识库…)的 列表 → 查看(渲染器) → 编辑(schema 表单)。
// 结构用 schema 编辑器,内容用 schema 驱动的数据表单;查看走类型渲染器(通用兜底)。

import { useState } from "react"
import { ArrowLeft, FileStack, Loader2, Pencil, Plus, Trash2 } from "lucide-react"
import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"
import { SchemaFieldsEditor } from "./schema-fields-editor"
import { SchemaDataForm } from "./schema-data-form"
import { ContentView } from "./content-render"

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

const inputCls =
  "w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

const emptyDraft = (): Draft => ({ name: "", kind: "", description: "", schema: [], data: {} })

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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
    setView(item)
  }

  function startEdit(full: Full) {
    setView(null)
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
    if (!draft.name.trim()) return setError("请填写名称")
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

  /* ---------------- 编辑 ---------------- */
  if (draft) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-8">
        <button
          onClick={() => setDraft(null)}
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回
        </button>
        <h2 className="mb-5 font-heading text-lg font-medium text-ink">
          {draft.id ? "编辑内容对象" : "新建内容对象"}
        </h2>

        <div className="flex flex-col gap-4">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">名称</span>
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="如《赤壁夜火》/ 饮料产品线" className={inputCls} />
          </label>
          <div className="flex gap-3">
            <label className="block flex-1">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">类型 kind</span>
              <input value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
                placeholder="novel / product_line …(可空)" className={inputCls} />
            </label>
            <label className="block flex-1">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">描述</span>
              <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="可空" className={inputCls} />
            </label>
          </div>

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">字段结构(schema)</span>
            <SchemaFieldsEditor rows={draft.schema} onChange={(schema) => setDraft({ ...draft, schema })} />
          </div>

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">内容</span>
            {draft.schema.some((f) => f.key.trim()) ? (
              <SchemaDataForm schema={draft.schema} value={draft.data} onChange={(data) => setDraft({ ...draft, data })} />
            ) : (
              <p className="rounded-md border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">
                先在上面定义字段结构,这里就能按结构录入内容
              </p>
            )}
          </div>

          {error && <p className="text-xs text-vermilion">{error}</p>}

          <div className="flex items-center gap-2">
            <button onClick={save} disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存
            </button>
            {draft.id && (
              <button onClick={() => remove(draft.id!)} disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-vermilion">
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </button>
            )}
          </div>
        </div>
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
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-heading text-lg font-medium text-ink">
              {view.name}
              {view.kind && (
                <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {view.kind}
                </span>
              )}
            </h2>
            {view.description && <p className="mt-1 text-sm text-muted-foreground">{view.description}</p>}
          </div>
          <button onClick={() => startEdit(view)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-sm text-ink transition-colors hover:border-foreground/25">
            <Pencil className="h-3.5 w-3.5" />
            编辑
          </button>
        </div>
        <ContentView kind={view.kind} schema={view.schema} data={view.data} />
      </div>
    )
  }

  /* ---------------- 列表 ---------------- */
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="font-heading text-lg font-medium text-ink">内容库</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            工作流经「内容输入」节点消费这里的共享产物(小说章节、剧本人物…)。
          </p>
        </div>
        <button onClick={() => { setError(null); setDraft(emptyDraft()) }}
          className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90">
          <Plus className="h-4 w-4" />
          新建
        </button>
      </div>

      {error && <p className="mb-3 text-xs text-vermilion">{error}</p>}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <FileStack className="h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">还没有内容对象。新建一个,供工作流消费。</p>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {items.map((item) => (
            <button key={item.id} onClick={() => openView(item.id)}
              className="flex flex-col items-start gap-1 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:border-foreground/25">
              <span className="flex w-full items-center justify-between gap-2">
                <span className="truncate font-medium text-ink">{item.name}</span>
                {item.kind && (
                  <span className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {item.kind}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
