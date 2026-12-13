"use client"

// 侧边栏展示个人的 OpenTV 积分余额。

import Link from "next/link"
import { ChevronRight, KeyRound, Loader2 } from "lucide-react"
import { creditsToYuan, fmtCredits, useCredits } from "./use-credits"

const SHELL =
  "group mx-1 mb-2 block rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-foreground/20"

/// 展示站内积分，生成额度由 AI 服务商判定。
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

  // **平台**没配密钥。别显示 0 —— 那会让用户以为是自己花光了,
  // 而这跟他没关系,他也没法自己解决
  if (state.kind === "unconfigured") {
    return (
      <div className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          暂不可用
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">平台还没配置 AI 服务,请联系管理员</p>
      </div>
    )
  }

  if (state.kind === "error") {
    return (
      <div className={SHELL}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">积分余额</span>
        </div>
        <p className="mt-1.5 text-[13px] text-destructive">{state.message}</p>
      </div>
    )
  }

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
        站内用量结算 · 生成额度以 AI 服务商为准
      </p>
    </Link>
  )
}
