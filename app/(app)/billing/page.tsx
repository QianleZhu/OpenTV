"use client"

import { useState } from "react"
import { Calendar, Wallet, TrendingUp, Plus, ArrowDownRight, ArrowUpRight, Gift } from "lucide-react"
import {
  CREDIT_ACCOUNT,
  USAGE_BY_MODEL,
  TOTAL_USED,
  TRANSACTIONS,
  type TxnType,
} from "@/lib/mock/app-data"
import { UsageChart } from "@/components/app/usage-chart"
import { RechargeDialog } from "@/components/app/recharge-dialog"

type Tab = "overview" | "model" | "logs"

const tabs: { key: Tab; label: string }[] = [
  { key: "overview", label: "用量总览" },
  { key: "model", label: "按模型" },
  { key: "logs", label: "交易记录" },
]

export default function BillingPage() {
  const [tab, setTab] = useState<Tab>("overview")
  const [recharge, setRecharge] = useState(false)

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">积分与账单</h2>
          <p className="mt-1 text-sm text-muted-foreground">调用 AI 会消耗积分。这里看用量、充值与明细。</p>
        </div>
        <button
          onClick={() => setRecharge(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          充值积分
        </button>
      </div>

      {/* summary cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          icon={<Wallet className="h-4 w-4" />}
          label="当前余额"
          value={CREDIT_ACCOUNT.balance.toLocaleString()}
          sub={`约可生成 ${Math.round(CREDIT_ACCOUNT.balance / 1840)} 条成片`}
          accent
        />
        <SummaryCard
          icon={<TrendingUp className="h-4 w-4" />}
          label="本月已消耗"
          value={CREDIT_ACCOUNT.monthlyUsed.toLocaleString()}
          sub={`占赠送额度 ${Math.round((CREDIT_ACCOUNT.monthlyUsed / CREDIT_ACCOUNT.monthlyGranted) * 100)}%`}
        />
        <SummaryCard
          icon={<Gift className="h-4 w-4" />}
          label="本月赠送额度"
          value={CREDIT_ACCOUNT.monthlyGranted.toLocaleString()}
          sub="专业版每月发放"
        />
      </div>

      {/* tabs + range */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-full px-4 py-1.5 text-sm transition-colors ${
                tab === t.key ? "bg-ink text-paper" : "text-muted-foreground hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-sm text-ink">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          最近 30 天
        </button>
      </div>

      {/* panels */}
      <div className="mt-5">
        {tab === "overview" && <OverviewPanel />}
        {tab === "model" && <ModelPanel />}
        {tab === "logs" && <LogsPanel />}
      </div>

      <RechargeDialog open={recharge} onClose={() => setRecharge(false)} />
    </div>
  )
}

function SummaryCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode
  label: string
  value: string
  sub: string
  accent?: boolean
}) {
  return (
    <div className={`rounded-xl border p-5 shadow-sm ${accent ? "border-vermilion/30 bg-vermilion/5" : "border-border bg-card"}`}>
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className={accent ? "text-vermilion" : ""}>{icon}</span>
        <span className="text-sm">{label}</span>
      </div>
      <p className="mt-3 font-heading text-3xl font-semibold tracking-tight text-ink tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}

function OverviewPanel() {
  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">每日消耗趋势</h3>
        <span className="text-sm text-muted-foreground">{USAGE_BY_MODEL.length} 个模型</span>
      </div>
      <UsageChart />
      <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
        {USAGE_BY_MODEL.slice(0, 10).map((m) => (
          <span
            key={m.key}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground/70"
          >
            <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
            {m.name}
          </span>
        ))}
      </div>
    </div>
  )
}

function ModelPanel() {
  const max = USAGE_BY_MODEL[0]?.credits ?? 1
  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-5 flex items-center justify-between">
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">按模型消耗</h3>
        <span className="text-sm text-muted-foreground">合计 {TOTAL_USED.toLocaleString()} 积分</span>
      </div>
      <div className="space-y-3">
        {USAGE_BY_MODEL.map((m) => {
          const pct = (m.credits / TOTAL_USED) * 100
          return (
            <div key={m.key} className="flex items-center gap-4">
              <div className="flex w-52 shrink-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: m.color }} />
                <span className="truncate text-sm text-ink">{m.name}</span>
              </div>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(m.credits / max) * 100}%`, background: m.color }}
                />
              </div>
              <span className="w-24 shrink-0 text-right text-sm tabular-nums text-ink">
                {m.credits.toLocaleString()}
              </span>
              <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {pct.toFixed(1)}%
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const txnMeta: Record<TxnType, { icon: React.ReactNode; className: string }> = {
  recharge: { icon: <ArrowUpRight className="h-4 w-4" />, className: "bg-sage/12 text-sage" },
  grant: { icon: <Gift className="h-4 w-4" />, className: "bg-sage/12 text-sage" },
  consume: { icon: <ArrowDownRight className="h-4 w-4" />, className: "bg-muted text-muted-foreground" },
}

function LogsPanel() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      {TRANSACTIONS.map((t) => {
        const meta = txnMeta[t.type]
        const positive = t.credits > 0
        return (
          <div key={t.id} className="flex items-center gap-4 border-b border-border px-5 py-4 last:border-0">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.className}`}>
              {meta.icon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{t.title}</p>
              <p className="truncate text-xs text-muted-foreground">{t.detail}</p>
            </div>
            <div className="text-right">
              <p className={`text-sm font-medium tabular-nums ${positive ? "text-sage" : "text-ink"}`}>
                {positive ? "+" : ""}
                {t.credits.toLocaleString()}
              </p>
              <p className="text-xs text-muted-foreground">{t.time}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
