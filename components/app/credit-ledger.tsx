"use client"

// 积分流水。
//
// 账单页原来的注释说「拿不到分模型明细,所以那些图表是永远兑现不了的承诺」——
// 那句话在**供应商额度**上是对的(它只给已用/剩余两个总数)。
// 但积分是我们自己记的账:每一笔都带 modelId 和计价快照,所以这里分得出模型、
// 分得出项目、也解释得清每一分钱是怎么算出来的。

import { useCallback, useEffect, useState } from "react"
import { ArrowDownLeft, ArrowUpRight, Loader2, Receipt } from "lucide-react"
import { modelLabel } from "@/lib/ai/model-registry"
import { cn } from "@/lib/utils"

type Row = {
  id: string
  delta: number
  balanceAfter: number
  kind: string
  modelId: string | null
  detail: unknown
  projectId: string | null
  note: string | null
  createdAt: string
}

const KIND_LABEL: Record<string, string> = {
  grant: "发放",
  spend: "生成",
  refund: "退回",
  adjust: "调整",
}

/// 文本那条流水的动词不是「生成」是「对话」—— 用户心里它们不是一件事
function kindLabel(kind: string, detail: unknown): string {
  if (kind === "spend" && (detail as { kind?: string } | null)?.kind === "text") return "对话"
  return KIND_LABEL[kind] ?? kind
}

/// 把计价快照还原成一句人话:「15 秒 · 720p」「3 张」「12.3k tokens」。
/// 快照里没有的字段就不写 —— 编一个出来比不写更糟
function describe(detail: unknown): string {
  if (!detail || typeof detail !== "object") return ""
  const d = detail as {
    kind?: string
    durationSec?: number
    quality?: string | null
    count?: number
    tokensIn?: number
    tokensOut?: number
  }
  if (d.kind === "video") {
    return [d.durationSec ? `${d.durationSec} 秒` : "", d.quality ?? ""].filter(Boolean).join(" · ")
  }
  if (d.kind === "image") return d.count && d.count > 1 ? `${d.count} 张` : "1 张"
  if (d.kind === "text") {
    // 输入输出分开写:输出比输入贵好几倍,合成一个总数就看不出钱花在哪
    const k = (n?: number) => (n && n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n ?? 0))
    return `↑${k(d.tokensIn)} ↓${k(d.tokensOut)} tokens`
  }
  return ""
}

export function CreditLedger() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback((after?: string) => {
    const url = after ? `/api/credits/ledger?cursor=${encodeURIComponent(after)}` : "/api/credits/ledger"
    return fetch(url, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("流水获取失败"))))
      .then((body: { rows: Row[]; nextCursor: string | null }) => {
        setRows((prev) => (after && prev ? [...prev, ...body.rows] : body.rows))
        setCursor(body.nextCursor)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载(避免 effect 内同步 setState)
    return () => clearTimeout(t)
  }, [load])

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Receipt className="h-4 w-4" />
        <span className="text-sm">积分流水</span>
      </div>

      {rows === null && !error && (
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      )}

      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

      {rows?.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          还没有积分变动。生成图片、视频或与 Agent 对话后都会记在这里。
        </p>
      )}

      {rows && rows.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {rows.map((r) => {
            const income = r.delta > 0
            const desc = describe(r.detail)
            return (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                    income ? "bg-sage/10 text-sage" : "bg-accent text-muted-foreground",
                  )}
                >
                  {income ? <ArrowDownLeft className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-ink">
                    {kindLabel(r.kind, r.detail)}
                    {r.modelId && ` · ${modelLabel(r.modelId)}`}
                    {desc && ` · ${desc}`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(r.createdAt).toLocaleString("zh-CN", { hour12: false })}
                    {r.note && ` · ${r.note}`}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={cn(
                      "text-[13px] font-medium tabular-nums",
                      income ? "text-sage" : "text-ink",
                    )}
                  >
                    {income ? "+" : ""}
                    {r.delta.toLocaleString("zh-CN")}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    余 {r.balanceAfter.toLocaleString("zh-CN")}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {cursor && (
        <button
          onClick={() => {
            setLoadingMore(true)
            void load(cursor).finally(() => setLoadingMore(false))
          }}
          disabled={loadingMore}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-40"
        >
          {loadingMore && <Loader2 className="h-3 w-3 animate-spin" />}
          加载更多
        </button>
      )}
    </section>
  )
}
