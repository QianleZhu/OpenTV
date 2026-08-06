"use client"

// 侧边栏的额度卡片:真查 Evolink(GET /v1/credits),不是 mock。取数逻辑在 use-credits.ts。
//
// ⚠️ 供应商**没有「本月配额」这个概念**,只给「已用 / 剩余」(而且分 token 与 user 两级)。
// 所以这张卡不能写「本月积分 · 已用 65%」——那个百分比需要一个月度分母,而分母不存在。
// 显示的是「真正会先卡住你的那个数」= min(账户余额, 密钥剩余),理由见 spendableCredits。

import Link from "next/link"
import { ChevronRight, Loader2, Wallet } from "lucide-react"
import { fmtCredits, keyIsBinding, spendableCredits, useCredits } from "./use-credits"

const SHELL =
  "group mx-1 mb-2 block rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-foreground/20"

export function CreditsCard() {
  const { state } = useCredits()

  if (state.kind === "loading") {
    return (
      <div className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">可用额度</span>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        </div>
        <div className="mt-2 h-6 w-24 animate-pulse rounded bg-muted" />
      </div>
    )
  }

  // 没配密钥:直接给去处,别显示 0 让人以为余额用光了
  if (state.kind === "unconfigured") {
    return (
      <Link href="/settings" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">可用额度</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink">
          <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
          还没填 API Key
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">去「设置 → AI 服务」填写后显示余额</p>
      </Link>
    )
  }

  if (state.kind === "error") {
    return (
      <Link href="/settings" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">可用额度</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 text-[13px] text-destructive">{state.message}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">点此检查密钥配置</p>
      </Link>
    )
  }

  const { credits } = state
  const binding = keyIsBinding(credits)
  // 只有「密钥额度是更紧的那一头」时进度条才有意义:那时分母(已用+剩余)真实存在
  const tokenTotal = credits.token.used + credits.token.remaining
  const usedPct = binding && tokenTotal > 0 ? Math.min(100, Math.round((credits.token.used / tokenTotal) * 100)) : 0

  return (
    <Link href="/billing" className={SHELL}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">可用额度</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="mt-1 font-heading text-2xl font-semibold text-ink tabular-nums">
        {fmtCredits(spendableCredits(credits))}
      </p>
      {binding ? (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-vermilion" style={{ width: `${usedPct}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            受本密钥额度限制(已用 {usedPct}%)· 账户余额 {fmtCredits(credits.user.remaining)}
          </p>
        </>
      ) : (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          账户累计已用 {fmtCredits(credits.user.used)}
          {credits.token.unlimited && " · 本密钥不限额"}
        </p>
      )}
    </Link>
  )
}
