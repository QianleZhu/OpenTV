"use client"

import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts"
import { DAILY_USAGE, MODELS } from "@/lib/mock/app-data"

function fmt(n: number) {
  return n.toLocaleString()
}

type UsageTooltipRow = {
  color?: string
  dataKey?: string | number
  value?: number | string
}

function isUsageTooltipRow(row: UsageTooltipRow): row is UsageTooltipRow & {
  dataKey: string
  value: number
} {
  return typeof row.dataKey === "string" && typeof row.value === "number" && row.value > 0
}

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: readonly UsageTooltipRow[]
  label?: string | number
}) {
  if (!active || !payload?.length) return null
  const rows = payload
    .filter(isUsageTooltipRow)
    .toSorted((a, b) => b.value - a.value)
    .slice(0, 8)
  return (
    <div className="min-w-52 rounded-xl border border-border bg-card p-3 shadow-lg">
      <p className="border-b border-border pb-2 font-heading text-sm font-semibold tracking-tight text-ink">
        2026-{label}
      </p>
      <div className="mt-2 space-y-1.5">
        {rows.map((r) => {
          const model = MODELS.find((m) => m.key === r.dataKey)
          return (
            <div key={r.dataKey} className="flex items-center gap-2 text-xs">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />
              <span className="flex-1 truncate text-muted-foreground">{model?.name ?? r.dataKey}</span>
              <span className="font-medium tabular-nums text-ink">{fmt(r.value)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function UsageChart() {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={DAILY_USAGE} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval={4}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(v) => (v >= 1000 ? `${v / 1000}k` : `${v}`)}
          />
          <Tooltip cursor={{ fill: "var(--accent)", opacity: 0.4 }} content={<CustomTooltip />} />
          {MODELS.map((m, i) => (
            <Bar
              key={m.key}
              dataKey={m.key}
              stackId="usage"
              fill={m.color}
              radius={i === MODELS.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
