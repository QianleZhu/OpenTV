"use client"

// schema 驱动的数据表单:按 SchemaFieldRow 树生成录入控件(编辑 data,而非 schema)。
// 与 SchemaFieldsEditor 是一对:那个编「结构」,这个按结构编「内容」。递归:
// string/number/boolean → 基础控件;object → 嵌套;array → 可增删的列表;json → 原始 JSON 文本兜底。

import { useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import type { SchemaFieldRow, SchemaFieldType } from "@/lib/workflow/node-catalog"

const inputCls =
  "w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/40 hover:border-foreground/25 focus:border-foreground/40"

/// 某类型的空初值(新增数组项 / 缺省时用)
function defaultFor(type: SchemaFieldType): unknown {
  switch (type) {
    case "number":
      return 0
    case "boolean":
      return false
    case "array":
      return []
    case "object":
      return {}
    case "image":
    case "audio":
    case "video":
      return null // 媒体字段:null = 尚未生产(通常由工作流写回)
    default:
      return "" // string;json 从 null 起手也可,这里用 "" 让文本框可编辑
  }
}

/// 媒体叶子:值 = { url, ... } 对象(与工作流媒体产物同形)。
/// v1 手动录入 URL + 图片预览;素材选择器接入与生产写回是后续切片。
function MediaLeaf({
  type,
  value,
  onChange,
}: {
  type: "image" | "audio" | "video"
  value: unknown
  onChange: (v: unknown) => void
}) {
  const url =
    value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string"
      ? (value as { url: string }).url
      : ""
  return (
    <div className="flex flex-col gap-1.5">
      <input
        value={url}
        onChange={(e) => {
          const next = e.target.value.trim()
          // 保留既有溯源字段(assetId 等),只改 url;清空 = 回到「尚未生产」
          const prev = value && typeof value === "object" ? (value as Record<string, unknown>) : {}
          onChange(next ? { ...prev, url: next } : null)
        }}
        placeholder="媒体 URL(通常由生产工作流写回,也可手动粘贴)"
        className={inputCls}
      />
      {type === "image" && /^(https?:\/\/|\/)/.test(url) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="max-h-32 w-fit rounded-md border border-border object-cover" />
      )}
      {!url && <p className="text-[11px] text-muted-foreground">尚未生产(由工作流写回)</p>}
    </div>
  )
}

/// json 叶子:保留本地文本以允许中间态非法输入,合法时回传解析值
function JsonLeaf({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() =>
    value === undefined ? "" : JSON.stringify(value, null, 2),
  )
  const [bad, setBad] = useState(false)
  return (
    <div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          try {
            onChange(e.target.value.trim() === "" ? null : JSON.parse(e.target.value))
            setBad(false)
          } catch {
            setBad(true)
          }
        }}
        rows={3}
        className={`${inputCls} resize-y font-mono text-xs`}
      />
      {bad && <p className="mt-0.5 text-[11px] text-destructive">JSON 格式不合法,暂未保存该字段</p>}
    </div>
  )
}

function ArrayField({
  item,
  value,
  label,
  onChange,
}: {
  item: SchemaFieldRow | undefined
  value: unknown[]
  /// 所属字段名(如「章节」),用于友好的「添加一章/一项」按钮文案
  label?: string
  onChange: (v: unknown[]) => void
}) {
  const elemType = item?.type ?? "string"
  const noun = label?.trim() ? `「${label.trim()}」` : "项"
  return (
    <div className="flex flex-col gap-1.5">
      {value.length === 0 && (
        <p className="rounded-md border border-dashed border-border px-2.5 py-2 text-center text-xs text-muted-foreground">
          还没有{noun},点下面添加
        </p>
      )}
      {value.map((el, i) => (
        <div key={i} className="rounded-md border border-border bg-card p-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground">第 {i + 1} 项</span>
            <button
              onClick={() => onChange(value.filter((_, idx) => idx !== i))}
              aria-label="删除该项"
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {item ? (
            <FieldValue
              field={item}
              value={el}
              onChange={(v) => onChange(value.map((old, idx) => (idx === i ? v : old)))}
            />
          ) : (
            <JsonLeaf value={el} onChange={(v) => onChange(value.map((old, idx) => (idx === i ? v : old)))} />
          )}
        </div>
      ))}
      <button
        onClick={() => onChange([...value, defaultFor(elemType)])}
        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-1.5 text-xs text-foreground/70 transition-colors hover:border-foreground/30 hover:text-ink"
      >
        <Plus className="h-3.5 w-3.5" />
        添加{noun}
      </button>
    </div>
  )
}

/// 单个字段的值控件(按 field.type 分派;object/array 递归)
function FieldValue({
  field,
  value,
  onChange,
}: {
  field: SchemaFieldRow
  value: unknown
  onChange: (v: unknown) => void
}) {
  switch (field.type) {
    case "number":
      return (
        <input
          type="number"
          value={typeof value === "number" ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          className={`${inputCls} tabular-nums`}
        />
      )
    case "boolean":
      return (
        <button
          onClick={() => onChange(!value)}
          role="switch"
          aria-checked={Boolean(value)}
          className={`relative h-5 w-9 rounded-full transition-colors ${value ? "bg-ink" : "bg-muted"}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-paper shadow-sm transition-all ${value ? "left-[18px]" : "left-0.5"}`}
          />
        </button>
      )
    case "object":
      return (
        <div className="mt-1 border-l-2 border-border pl-2.5">
          <ObjectFields
            fields={field.fields ?? []}
            value={value && typeof value === "object" ? (value as Record<string, unknown>) : {}}
            onChange={onChange}
          />
        </div>
      )
    case "array":
      return (
        <ArrayField
          item={field.items}
          value={Array.isArray(value) ? value : []}
          label={field.key}
          onChange={onChange}
        />
      )
    case "image":
    case "audio":
    case "video":
      return <MediaLeaf type={field.type} value={value} onChange={onChange} />
    case "json":
      return <JsonLeaf value={value} onChange={onChange} />
    default:
      return (
        <textarea
          value={typeof value === "string" ? value : value == null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value)}
          rows={1}
          className={`${inputCls} resize-y`}
        />
      )
  }
}

function ObjectFields({
  fields,
  value,
  onChange,
}: {
  fields: SchemaFieldRow[]
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
}) {
  const rows = fields.filter((f) => f.key.trim())
  if (rows.length === 0) {
    return <p className="text-xs text-muted-foreground">该结构未定义字段</p>
  }
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((field) => {
        const key = field.key.trim()
        return (
          <label key={key} className="block">
            <span className="mb-1 block text-[13px] text-ink">
              {key}
              {field.description && (
                <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                  {field.description}
                </span>
              )}
            </span>
            <FieldValue
              field={field}
              value={value[key]}
              onChange={(v) => onChange({ ...value, [key]: v })}
            />
          </label>
        )
      })}
    </div>
  )
}

/// 顶层入口:按 schema(顶层是一组具名字段)编辑一个对象
export function SchemaDataForm({
  schema,
  value,
  onChange,
}: {
  schema: SchemaFieldRow[]
  value: Record<string, unknown>
  onChange: (value: Record<string, unknown>) => void
}) {
  return <ObjectFields fields={schema} value={value ?? {}} onChange={onChange} />
}
