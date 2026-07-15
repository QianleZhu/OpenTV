"use client"

// 内容对象的只读渲染:通用、由 结构(schema)+ 内容(data)递归排版,不按 kind 做专属分支。
// 把内容排成清爽的「文档 / 卡片」,让创作者觉得内容被精心排版过,而非在看表单。

import type { ReactNode } from "react"
import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"

/// 无结构兜底:直接对 data 通用递归(对象逐键、数组逐项)
function GenericDataRenderer({ data }: { data: unknown }): ReactNode {
  if (data === null || data === undefined) {
    return <span className="text-muted-foreground/40">—</span>
  }

  if (typeof data === "string") {
    if (data.trim() === "") return <span className="text-muted-foreground/40">—</span>
    return <div className="whitespace-pre-wrap leading-relaxed text-ink">{data}</div>
  }

  if (typeof data === "number") {
    return <span className="tabular-nums text-ink">{String(data)}</span>
  }

  if (typeof data === "boolean") {
    return <span className="text-ink">{data ? "是" : "否"}</span>
  }

  if (Array.isArray(data)) {
    if (data.length === 0) return <span className="text-sm text-muted-foreground/50">(空)</span>
    return (
      <ul className="mt-1 list-inside list-disc space-y-2 text-ink">
        {data.map((item, i) => (
          <li key={i}>
            <GenericDataRenderer data={item} />
          </li>
        ))}
      </ul>
    )
  }

  if (typeof data === "object") {
    const keys = Object.keys(data)
    if (keys.length === 0) return <span className="text-sm text-muted-foreground/50">(空)</span>
    return (
      <div className="mt-2 flex flex-col gap-4">
        {keys.map((k) => (
          <div key={k} className="flex flex-col gap-1.5 border-l-2 border-border/40 pl-4">
            <span className="text-sm font-medium text-ink">{k}</span>
            <div className="text-base">
              <GenericDataRenderer data={(data as Record<string, unknown>)[k]} />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return <span className="text-ink">{String(data)}</span>
}

/// 按字段类型渲染值;object/array 递归
function renderValue(type: string, data: unknown, fieldSchema: SchemaFieldRow): ReactNode {
  if (data === undefined || data === null) {
    return <span className="text-muted-foreground/40">—</span>
  }

  switch (type) {
    case "string":
      if (typeof data !== "string" || data.trim() === "") {
        return <span className="text-muted-foreground/40">—</span>
      }
      return <div className="whitespace-pre-wrap leading-relaxed text-ink">{data}</div>

    case "number":
      return <span className="tabular-nums text-ink">{String(data)}</span>

    case "boolean":
      return <span className="text-ink">{data ? "是" : "否"}</span>

    case "object":
      if (fieldSchema.fields && fieldSchema.fields.length > 0) {
        return (
          <div className="mt-2 flex flex-col gap-5">
            {fieldSchema.fields.map((f) => (
              <div key={f.key} className="flex flex-col gap-1.5 border-l-2 border-border/40 pl-4">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-ink">{f.key}</span>
                  {f.description && <span className="text-xs text-muted-foreground">{f.description}</span>}
                </div>
                <div className="text-base">
                  {renderValue(f.type, (data as Record<string, unknown>)?.[f.key], f)}
                </div>
              </div>
            ))}
          </div>
        )
      }
      return <GenericDataRenderer data={data} />

    case "array": {
      if (!Array.isArray(data)) return <span className="text-muted-foreground/40">—</span>
      if (data.length === 0) return <span className="text-sm text-muted-foreground/50">(空)</span>

      const itemSchema = fieldSchema.items
      const isObjectItem =
        itemSchema?.type === "object" && itemSchema.fields && itemSchema.fields.length > 0

      if (isObjectItem) {
        return (
          <div className="mt-3 flex flex-col gap-4">
            {data.map((item, index) => (
              <div
                key={index}
                className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <div className="border-b border-border/40 pb-2 font-mono text-xs text-muted-foreground">
                  #{index + 1}
                </div>
                <div className="flex flex-col gap-5">
                  {itemSchema.fields!.map((f) => (
                    <div key={f.key} className="flex flex-col gap-1.5">
                      <div className="flex items-baseline gap-2">
                        <span className="text-sm font-medium text-ink">{f.key}</span>
                        {f.description && (
                          <span className="text-xs text-muted-foreground">{f.description}</span>
                        )}
                      </div>
                      <div className="text-base">{renderValue(f.type, item?.[f.key], f)}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      }
      return (
        <ul className="mt-1 list-inside list-disc space-y-1.5 text-ink">
          {data.map((item, index) => (
            <li key={index}>
              {itemSchema ? renderValue(itemSchema.type, item, itemSchema) : String(item)}
            </li>
          ))}
        </ul>
      )
    }

    case "image":
    case "audio":
    case "video": {
      // 媒体字段:值 = { url, ... } 对象。人工确认内容库的关键——定妆照/成片要看得见。
      const url =
        data && typeof data === "object" && typeof (data as { url?: unknown }).url === "string"
          ? (data as { url: string }).url
          : ""
      if (!url) return <span className="text-sm text-muted-foreground/50">尚未生产</span>
      if (type === "image") {
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={url} alt={fieldSchema.key} className="mt-1 max-h-48 w-fit rounded-lg border border-border object-cover shadow-sm" />
      }
      if (type === "video") {
        return <video src={url} controls className="mt-1 max-h-56 w-fit rounded-lg border border-border shadow-sm" />
      }
      return <audio src={url} controls className="mt-1 w-full max-w-sm" />
    }

    case "json":
    default:
      return (
        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-background p-4 font-mono text-xs text-ink shadow-sm">
          {JSON.stringify(data, null, 2)}
        </pre>
      )
  }
}

export function ContentView({
  schema,
  data,
}: {
  schema: SchemaFieldRow[]
  data: unknown
}) {
  const safeData = (data as Record<string, unknown>) || {}

  if (!schema || schema.length === 0) {
    return (
      <div className="flex w-full flex-col gap-6">
        <GenericDataRenderer data={safeData} />
      </div>
    )
  }

  const topLevelFields = schema.filter((f) => f.key.trim())

  return (
    <div className="flex w-full flex-col gap-8">
      {topLevelFields.map((f) => (
        <section key={f.key} className="flex flex-col gap-3">
          <header className="flex flex-col gap-1">
            <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">{f.key}</h2>
            {f.description && (
              <p className="text-sm leading-relaxed text-muted-foreground">{f.description}</p>
            )}
          </header>
          <div className="text-base">{renderValue(f.type, safeData[f.key], f)}</div>
        </section>
      ))}
    </div>
  )
}
