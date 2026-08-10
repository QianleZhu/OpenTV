"use client"

// 侧边栏的额度卡片:真查 Evolink(GET /v1/credits),不是 mock。取数逻辑在 use-credits.ts。
//
// ⚠️ 供应商**没有「本月配额」这个概念**,只给「已用 / 剩余」(而且分 token 与 user 两级)。
// 所以这张卡不能写「本月积分 · 已用 65%」——那个百分比需要一个月度分母,而分母不存在。
// 显示的是「真正会先卡住你的那个数」= min(密钥剩余, 账户余额),理由见 spendableCredits。
// 「已用」一律取 **apikey 维度**(token.used):user.used 是整个账号的历史累计,不是这把密钥的消耗。

import Link from "next/link"
import { ChevronRight, Loader2, Wallet } from "lucide-react"
import { bindingSide, fmtCredits, keyUsedPercent, spendableCredits, usedCredits, useCredits } from "./use-credits"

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

  // 走平台密钥:显示的是**我们的积分**,点进去是充值页。
  // 和下面「自己密钥」那一支刻意长得不一样 —— 两种钱混淆了比不显示更糟
  if (state.kind === "platform") {
    return (
      <Link href="/billing" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-lg font-semibold tabular-nums text-ink">
            {state.balance.toLocaleString("zh-CN")}
          </span>
          <span className="text-[11px] text-muted-foreground">
            ≈ ¥{(state.balance * 0.01).toFixed(2)}
          </span>
        </p>
        {state.balance <= 0 && (
          <p className="mt-1 text-[11px] text-destructive">积分已用完,无法继续生成</p>
        )}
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
  const pct = keyUsedPercent(credits)

  return (
    <Link href="/billing" className={SHELL}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">可用额度</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="mt-1 font-heading text-2xl font-semibold text-ink tabular-nums">
        {fmtCredits(spendableCredits(credits))}
      </p>
      {/* 进度条 = 本密钥额度的消耗比例;不限额的密钥没有分母,不画 */}
      {pct !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-vermilion" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        本密钥已用 {fmtCredits(usedCredits(credits))}
        {pct !== null && ` (${pct}%)`}
        {credits.token.unlimited && " · 不限额"}
      </p>
      {/* 可用额度低于密钥剩余时要说明原因,否则用户会以为密钥额度算错了 */}
      {bindingSide(credits) === "account" && !credits.token.unlimited && (
        <p className="mt-0.5 text-[11px] text-muted-foreground">受账户余额限制</p>
      )}
    </Link>
  )
}
