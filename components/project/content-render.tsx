"use client"

// 内容对象的只读渲染:已知 kind 用专属渲染器,未知 kind 走 schema 驱动的通用视图。
// 加新专属渲染器:在 RENDERERS 里按 kind 登记一个组件即可。

import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"

/* ---------------- 通用渲染(schema 兜底) ---------------- */

function ValueView({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground/50">—</span>
  }
  if (Array.isArray(value)) {
    return (
      <ol className="flex flex-col gap-1.5">
        {value.map((el, i) => (
          <li key={i} className="rounded-md border border-border bg-card px-2.5 py-1.5">
            <span className="mb-0.5 block text-[10px] text-muted-foreground">第 {i + 1} 项</span>
            <ValueView value={el} />
          </li>
        ))}
      </ol>
    )
  }
  if (typeof value === "object") {
    return (
      <div className="flex flex-col gap-1.5">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="text-sm">
            <span className="mr-1.5 font-mono text-[11px] text-muted-foreground">{k}</span>
            <ValueView value={v} />
          </div>
        ))}
      </div>
    )
  }
  if (typeof value === "boolean") return <span className="text-ink">{value ? "是" : "否"}</span>
  return <span className="whitespace-pre-wrap text-ink">{String(value)}</span>
}

function GenericView({ schema, data }: { schema: SchemaFieldRow[]; data: unknown }) {
  const rows = schema.filter((f) => f.key.trim())
  const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : {}
  // 有 schema 按声明字段展示(带描述/顺序);无 schema 直接渲染 data
  if (rows.length === 0) return <ValueView value={data} />
  return (
    <div className="flex flex-col gap-4">
      {rows.map((f) => {
        const key = f.key.trim()
        return (
          <div key={key}>
            <p className="mb-1 text-[13px] font-medium text-ink">
              {key}
              {f.description && (
                <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                  {f.description}
                </span>
              )}
            </p>
            <ValueView value={obj[key]} />
          </div>
        )
      })}
    </div>
  )
}

/* ---------------- 专属渲染:product_line(产品线) ---------------- */

type Product = { name?: string; flavor?: string; color?: string; scene?: string }

function ProductLineView({ data }: { data: unknown }) {
  const products =
    data && typeof data === "object" && Array.isArray((data as { products?: unknown }).products)
      ? ((data as { products: Product[] }).products)
      : []
  if (products.length === 0) {
    return <p className="text-sm text-muted-foreground">还没有产品</p>
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {products.map((p, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-4">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[9px] font-medium text-paper">
              {i}
            </span>
            <span className="font-medium text-ink">{p.name ?? "未命名"}</span>
            {p.color && (
              <span className="ml-auto rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {p.color}
              </span>
            )}
          </div>
          {p.flavor && <p className="text-sm text-foreground/80">{p.flavor}</p>}
          {p.scene && <p className="mt-1 text-xs text-muted-foreground">画面:{p.scene}</p>}
        </div>
      ))}
    </div>
  )
}

/* ---------------- 注册表 + 入口 ---------------- */

const RENDERERS: Record<string, (props: { schema: SchemaFieldRow[]; data: unknown }) => React.ReactNode> = {
  product_line: ({ data }) => <ProductLineView data={data} />,
}

export function ContentView({
  kind,
  schema,
  data,
}: {
  kind: string | null
  schema: SchemaFieldRow[]
  data: unknown
}) {
  const bespoke = kind ? RENDERERS[kind] : undefined
  if (bespoke) return <>{bespoke({ schema, data })}</>
  return <GenericView schema={schema} data={data} />
}
