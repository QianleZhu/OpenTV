"use client"

// 结构化字段定义编辑器(schema 编辑器):递归的 key/type/description 行,支持对象嵌套与数组元素。
// Agent 输出 schema、内容库对象 schema 共用这一套。值即 SchemaFieldRow[]。

import { Plus, Trash2 } from "lucide-react"
import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"
import { Select } from "@/components/ui/select"

export const SCHEMA_TYPE_OPTIONS = [
  { value: "string", label: "文本" },
  { value: "number", label: "数字" },
  { value: "boolean", label: "布尔" },
  { value: "array", label: "数组" },
  { value: "object", label: "对象" },
  { value: "json", label: "任意 JSON" },
  // 媒体字段:值 = { url, ... } 对象(与工作流媒体产物同形),通常由生产写回
  { value: "image", label: "图片" },
  { value: "audio", label: "音频" },
  { value: "video", label: "视频" },
]

const emptyRow = (): SchemaFieldRow => ({ key: "", type: "string", description: "" })

const miniInputCls =
  "h-8 min-w-0 rounded-md border border-border bg-card px-2.5 text-xs text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

// 描述行:无边框、透明底,读作卡片内的说明文字(hover/聚焦才浮现边框),减少「框套框」的割裂感
const descInputCls =
  "mt-1 h-7 w-full rounded-md border border-transparent bg-transparent px-2.5 text-xs text-foreground/65 outline-none transition-colors placeholder:text-muted-foreground/40 hover:border-border focus:border-foreground/40 focus:bg-card"

/// 类型专属子结构(递归):对象展开子字段,数组展开元素定义;标量与任意 JSON 无子结构。
function SchemaTypeBody({
  node,
  onChange,
}: {
  node: SchemaFieldRow
  onChange: (node: SchemaFieldRow) => void
}) {
  if (node.type === "object") {
    return (
      <div className="mt-1.5 border-l-2 border-border pl-2.5">
        <SchemaFieldList
          rows={node.fields ?? []}
          onChange={(fields) => onChange({ ...node, fields })}
        />
      </div>
    )
  }
  if (node.type === "array") {
    const item = node.items ?? emptyRow()
    return (
      <div className="mt-1.5 rounded-md border border-dashed border-border p-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[11px] text-muted-foreground">元素类型</span>
          <div className="w-28">
            <Select
              value={item.type}
              options={SCHEMA_TYPE_OPTIONS}
              onChange={(v) =>
                onChange({ ...node, items: { ...item, type: v as SchemaFieldRow["type"] } })
              }
            />
          </div>
        </div>
        {/* 元素本身若是对象/数组,继续向下递归 */}
        <SchemaTypeBody node={item} onChange={(items) => onChange({ ...node, items })} />
      </div>
    )
  }
  return null
}

/// 一组具名字段(顶层与对象的子字段共用);每行 = 键名 + 类型 + 含义,按类型递归展开。
function SchemaFieldList({
  rows,
  onChange,
}: {
  rows: SchemaFieldRow[]
  onChange: (rows: SchemaFieldRow[]) => void
}) {
  const update = (i: number, next: SchemaFieldRow) =>
    onChange(rows.map((row, idx) => (idx === i ? next : row)))
  const remove = (i: number) => onChange(rows.filter((_, idx) => idx !== i))

  return (
    <div className="flex flex-col gap-1.5">
      {rows.length === 0 && (
        <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-center text-xs text-muted-foreground">
          还没有字段
        </p>
      )}
      {rows.map((row, i) => (
        <div key={i} className="rounded-md border border-border bg-background p-2">
          <div className="flex items-center gap-1.5">
            <input
              value={row.key}
              onChange={(e) => update(i, { ...row, key: e.target.value })}
              placeholder="字段名"
              className={`${miniInputCls} flex-1 font-mono`}
            />
            <div className="w-24 shrink-0">
              <Select
                value={row.type}
                options={SCHEMA_TYPE_OPTIONS}
                onChange={(v) => update(i, { ...row, type: v as SchemaFieldRow["type"] })}
              />
            </div>
            <button
              onClick={() => remove(i)}
              aria-label="删除字段"
              className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            value={row.description}
            onChange={(e) => update(i, { ...row, description: e.target.value })}
            placeholder="含义说明(引导模型如何填这个字段)"
            className={descInputCls}
          />
          <SchemaTypeBody node={row} onChange={(next) => update(i, next)} />
        </div>
      ))}
      <button
        onClick={() => onChange([...rows, emptyRow()])}
        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-1.5 text-xs text-foreground/70 transition-colors hover:border-foreground/30 hover:text-ink"
      >
        <Plus className="h-3.5 w-3.5" />
        添加字段
      </button>
    </div>
  )
}

/// 顶层入口:一组具名字段(对象的属性)。
export function SchemaFieldsEditor({
  rows,
  onChange,
}: {
  rows: SchemaFieldRow[]
  onChange: (rows: SchemaFieldRow[]) => void
}) {
  return <SchemaFieldList rows={rows} onChange={onChange} />
}
