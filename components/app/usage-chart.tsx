"use client"

// 每日消耗趋势(按模型堆叠)。
//
// 这个组件 2026-08-06 被删过一次,理由是「数据源不存在」—— 当时只有供应商的两个总数。
// 现在喂的是我们自己的积分流水聚合,每根柱子都能拆到模型。数据由调用方传入,
// 组件本身不取数(充值页那三个 tab 共用同一份 /api/credits/usage 结果,别各取各的)。

import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts"

export type UsageModel = { key: string; name: string; color: string }

type TooltipRow = { color?: string; dataKey?: string | number; value?: number | string }

function isRow(row: TooltipRow): row is TooltipRow & { dataKey: string; value: number } {
  return typeof row.dataKey === "string" && typeof row.value === "number" && row.value > 0
}

function CustomTooltip({
  active,
  payload,
  label,
  models,
}: {
  active?: boolean
  payload?: readonly TooltipRow[]
  label?: string | number
  models: UsageModel[]
}) {
  if (!active || !payload?.length) return null
  const rows = payload.filter(isRow).toSorted((a, b) => b.value - a.value)
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  return (
    <div className="min-w-56 rounded-xl border border-border bg-card p-3 shadow-lg">
      <p className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
        <span className="font-heading text-sm font-semibold tracking-tight text-ink">{label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          共 {total.toLocaleString("zh-CN")} 积分 · ¥{(total * 0.01).toFixed(2)}
        </span>
      </p>
      <div className="mt-2 space-y-1.5">
        {rows.slice(0, 8).map((r) => (
          <div key={r.dataKey} className="flex items-center gap-2 text-xs">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />
            <span className="flex-1 truncate text-muted-foreground">
              {models.find((m) => m.key === r.dataKey)?.name ?? r.dataKey}
            </span>
            <span className="font-medium tabular-nums text-ink">{r.value.toLocaleString("zh-CN")}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function UsageChart({
  data,
  models,
}: {
  data: Record<string, string | number>[]
  models: UsageModel[]
}) {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            // 天数多时抽稀,否则标签挤成一团
            interval={data.length > 40 ? 6 : data.length > 14 ? 3 : 0}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
          />
          <Tooltip
            cursor={{ fill: "var(--accent)", opacity: 0.4 }}
            content={<CustomTooltip models={models} />}
          />
          {models.map((m, i) => (
            <Bar
              key={m.key}
              dataKey={m.key}
              stackId="usage"
              fill={m.color}
              radius={i === models.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
