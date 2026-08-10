"use client"

// 积分与账单。
//
// ## 这三个 tab 曾经被删过一次
// 2026-08-06 的 dc83b04 把「用量总览 / 按模型 / 交易记录」下掉了,理由不是「先做别的」,
// 而是**它们永远兑现不了**:数据源是供应商的额度接口,它只给「已用 / 剩余」两个总数,
// 拿不到分模型明细,那张堆叠柱状图没有真实数据可以对接,留着就是持续误导。
//
// 2026-08-10 三类调用(视频/图片/文本)全部接入我们**自己的**积分之后,那个前提没了:
// 每一笔流水都带 modelId、时间和计价快照,所以按天堆叠、按模型排名、逐条明细全都成立。
// 于是把页面拿回来,数据全部是真的 —— **这次没有一个数字是编的**。
//
// ⚠️ 唯一还是占位的是「充值」那一块:支付通道没接,套餐与汇率是待定值。
// 那个 tab 自己会说清楚,不假装成功。

import { useState } from "react"
import Link from "next/link"
import { ArrowRight, Gift, TrendingUp, Wallet } from "lucide-react"
import { CreditLedger } from "@/components/app/credit-ledger"
import { RechargePanel } from "@/components/app/recharge-panel"
import { ModelPanel, OverviewPanel } from "@/components/app/usage-panels"
import { creditsToYuan, fmtCredits, useCredits } from "@/components/app/use-credits"
import { useUsage } from "@/components/app/use-usage"
import { cn } from "@/lib/utils"

type Tab = "overview" | "model" | "logs" | "recharge"

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "用量总览" },
  { key: "model", label: "按模型" },
  { key: "logs", label: "交易记录" },
  { key: "recharge", label: "充值" },
]

const RANGES = [7, 30, 90] as const

export default function BillingPage() {
  const { state } = useCredits()
  const [tab, setTab] = useState<Tab>("overview")
  const [days, setDays] = useState<number>(30)
  const usage = useUsage(days)

  const ownKey = state.kind === "own-key"

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">积分与账单</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          生成图片、视频与 Agent 对话都会消耗积分。这里看用量、明细与充值。
        </p>
      </div>

      {/* 自带密钥的人根本不走积分,给他一整套积分统计是误导 —— 直说 */}
      {ownKey ? (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <p className="text-lg text-ink">你在使用自有密钥</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            生成消耗的是你自己账户的服务额度,不扣平台积分,所以这里没有用量与账单。
            余额与明细请到服务商控制台查看。
          </p>
          <Link
            href="/settings"
            className="mt-3 inline-flex items-center gap-1 text-sm text-vermilion"
          >
            去「设置 → AI 服务」
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <SummaryCard
              icon={<Wallet className="h-4 w-4" />}
              label="当前余额"
              value={state.kind === "ok" ? fmtCredits(state.balance) : "—"}
              sub={state.kind === "ok" ? `约 ¥${creditsToYuan(state.balance)}` : "读取中…"}
              accent
            />
            <SummaryCard
              icon={<TrendingUp className="h-4 w-4" />}
              label={`近 ${days} 天消耗`}
              value={usage.kind === "ok" ? usage.usage.spent.toLocaleString("zh-CN") : "—"}
              sub={
                usage.kind === "ok"
                  ? `约 ¥${(usage.usage.spent * 0.01).toFixed(2)}` +
                    // 退回是「花了又退回来的」,不写出来的话用户会觉得消耗对不上
                    (usage.usage.refunded > 0
                      ? ` · 已退回 ${usage.usage.refunded.toLocaleString("zh-CN")}`
                      : "")
                  : "统计中…"
              }
            />
            <SummaryCard
              icon={<Gift className="h-4 w-4" />}
              label={`近 ${days} 天入账`}
              value={usage.kind === "ok" ? usage.usage.granted.toLocaleString("zh-CN") : "—"}
              sub="充值与赠送"
            />
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "rounded-full px-4 py-1.5 text-sm transition-colors",
                    tab === t.key ? "bg-ink text-paper" : "text-muted-foreground hover:text-ink",
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {/* 区间只对统计类 tab 有意义:流水是游标分页的,充值更无关 */}
            {(tab === "overview" || tab === "model") && (
              <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1">
                {RANGES.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDays(d)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-sm transition-colors",
                      days === d ? "bg-accent text-ink" : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    {d} 天
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5">
            {tab === "overview" && <OverviewPanel state={usage} />}
            {tab === "model" && <ModelPanel state={usage} />}
            {tab === "logs" && <CreditLedger />}
            {tab === "recharge" && <RechargePanel />}
          </div>
        </>
      )}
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
    <div
      className={cn(
        "rounded-xl border p-5 shadow-sm",
        accent ? "border-vermilion/30 bg-vermilion/5" : "border-border bg-card",
      )}
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className={accent ? "text-vermilion" : ""}>{icon}</span>
        <span className="text-sm">{label}</span>
      </div>
      <p className="mt-3 font-heading text-3xl font-semibold tracking-tight text-ink tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}
