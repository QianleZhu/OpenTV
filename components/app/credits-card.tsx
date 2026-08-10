"use client"

// 侧边栏的积分卡片。取数逻辑在 use-credits.ts。
//
// ⚠️ 2026-08-10 大改:以前这里显示的是**供应商额度**(min(密钥剩余, 账户余额)、
// 消耗进度条、「受账户余额限制」的说明……)。三类调用全部接进我们自己的积分之后,
// 那一整套都没了——余额就是一个整数,没有第二个数字要解释,也没有分母可以画进度条
// (积分没有「总量」这个概念,充多少是多少)。

import Link from "next/link"
import { ChevronRight, KeyRound, Loader2, Wallet } from "lucide-react"
import { creditsToYuan, fmtCredits, useCredits } from "./use-credits"

const SHELL =
  "group mx-1 mb-2 block rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-foreground/20"

export function CreditsCard() {
  const { state } = useCredits()

  if (state.kind === "loading") {
    return (
      <div className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        </div>
        <div className="mt-2 h-6 w-24 animate-pulse rounded bg-muted" />
      </div>
    )
  }

  // 两条路都不通:直接给去处,别显示 0 让人以为余额用光了
  if (state.kind === "unconfigured") {
    return (
      <Link href="/settings" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink">
          <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
          还不能生成
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">去「设置 → AI 服务」填自己的 API Key</p>
      </Link>
    )
  }

  // 自带密钥:烧的是他自己账户的额度,我们不计积分。**不显示任何数字** ——
  // 那个数在供应商控制台里,不在我们这儿,编一个出来只会误导
  if (state.kind === "own-key") {
    return (
      <Link href="/settings" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">计费方式</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          使用自有密钥
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">消耗你自己的服务额度,不扣平台积分</p>
      </Link>
    )
  }

  if (state.kind === "error") {
    return (
      <Link href="/settings" className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 text-[13px] text-destructive">{state.message}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">点此检查配置</p>
      </Link>
    )
  }

  const empty = state.balance <= 0
  return (
    <Link href="/billing" className={SHELL}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">积分余额</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="font-heading text-2xl font-semibold text-ink tabular-nums">
          {fmtCredits(state.balance)}
        </span>
        <span className="text-[11px] text-muted-foreground">≈ ¥{creditsToYuan(state.balance)}</span>
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {empty ? (
          <span className="text-destructive">积分已用完,无法继续生成</span>
        ) : (
          "生成图片、视频与对话都从这里扣"
        )}
      </p>
    </Link>
  )
}
