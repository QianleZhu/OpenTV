"use client"

// 「用量总览」与「按模型」两个面板。数据由调用方传入(页面取一次,三个 tab 共用)。
//
// 空态是认真写的:新用户一条流水都没有,这时候画一张全是 0 的图比不画更糟 ——
// 它看起来像「统计坏了」。所以直接说「还没有消耗」。

import { Loader2 } from "lucide-react"
import { UsageChart } from "./usage-chart"
import type { UsageState } from "./use-usage"

const yuan = (credits: number) => `¥${(credits * 0.01).toFixed(2)}`

function Shell({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">{title}</h3>
        {extra}
      </div>
      {children}
    </div>
  )
}

function Pending({ state }: { state: Exclude<UsageState, { kind: "ok" }> }) {
  if (state.kind === "loading") {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">统计中…</span>
      </div>
    )
  }
  return <p className="py-16 text-center text-sm text-destructive">{state.message}</p>
}

function Empty({ hint }: { hint: string }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center gap-1.5 text-center">
      <p className="text-sm text-ink">这段时间还没有积分消耗</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

export function OverviewPanel({ state }: { state: UsageState }) {
  if (state.kind !== "ok") {
    return (
      <Shell title="每日消耗趋势">
        <Pending state={state} />
      </Shell>
    )
  }
  const { usage } = state
  return (
    <Shell
      title="每日消耗趋势"
      extra={
        <span className="text-sm text-muted-foreground">
          {usage.models.length > 0 ? `${usage.models.length} 个模型` : ""}
        </span>
      }
    >
      {usage.models.length === 0 ? (
        <Empty hint="生成图片、视频或与 Agent 对话后,这里会按天堆叠出每个模型的花销" />
      ) : (
        <>
          <UsageChart data={usage.daily} models={usage.models} />
          <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
            {usage.models.map((m) => (
              <span
                key={m.key}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground/70"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
                {m.name}
              </span>
            ))}
          </div>
        </>
      )}
    </Shell>
  )
}

export function ModelPanel({ state }: { state: UsageState }) {
  if (state.kind !== "ok") {
    return (
      <Shell title="按模型消耗">
        <Pending state={state} />
      </Shell>
    )
  }
  const { byModel, spent } = state.usage
  // 条形按**最大值**归一(看得出相对差距),百分比按**总和**算(看得出占比)——
  // 两个分母不同是有意的:都用总和的话,一家独大时其余全挤成看不见的细线
  const max = byModel[0]?.credits ?? 1

  return (
    <Shell
      title="按模型消耗"
      extra={
        <span className="text-sm text-muted-foreground">
          合计 {spent.toLocaleString("zh-CN")} 积分 · {yuan(spent)}
        </span>
      }
    >
      {byModel.length === 0 ? (
        <Empty hint="有消耗之后,这里会按模型排出花钱最多的那几个" />
      ) : (
        <div className="space-y-3">
          {byModel.map((m) => (
            <div key={m.modelId} className="flex items-center gap-4">
              <div className="flex w-44 shrink-0 items-center gap-2 sm:w-52">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: m.color }} />
                <span className="truncate text-sm text-ink">{m.label}</span>
              </div>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(m.credits / max) * 100}%`, background: m.color }}
                />
              </div>
              <span className="w-20 shrink-0 text-right text-sm tabular-nums text-ink sm:w-24">
                {m.credits.toLocaleString("zh-CN")}
              </span>
              <span className="hidden w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">
                {yuan(m.credits)}
              </span>
              <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {spent > 0 ? `${((m.credits / spent) * 100).toFixed(1)}%` : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
    </Shell>
  )
}
