"use client"

// 侧边栏的额度卡片:真查 Evolink(GET /v1/credits),不是 mock。
//
// ⚠️ 供应商**没有「本月配额」这个概念**,只给「已用 / 剩余」两个数(而且分 token 与 user 两级)。
// 所以这张卡不能写「本月积分 · 已用 65%」——那个百分比需要一个月度分母,而分母不存在。
// 老版本是 mock 数据编出来的,换成真数据后必须跟着改口径:
//   · 大数字 = user.remaining(账户余额,与用哪把 key 无关)
//   · 进度条 = **仅当这把 key 有额度上限时**才画(used /(used+remaining) 是这把 key 的消耗比例,
//     分母是真实存在的);unlimited 的 key 不画条,只报累计已用。
//
// 四种状态都得如实显示,一个都不能糊:加载中 / 没配密钥(给去处) / 查询失败 / 正常。

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronRight, Loader2, Wallet } from "lucide-react"

type Credits = {
  token: { remaining: number; used: number; unlimited: boolean }
  user: { remaining: number; used: number }
}

type State =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string }
  | { kind: "ok"; credits: Credits }

/// 额度是小数(如 99416.4429),展示取整——小数位对余额判断没有意义
const fmt = (n: number) => Math.round(n).toLocaleString()

export function CreditsCard() {
  const [state, setState] = useState<State>({ kind: "loading" })

  useEffect(() => {
    let alive = true
    fetch("/api/credits", { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(({ ok, body }) => {
        if (!alive) return
        if (body?.configured === false) return setState({ kind: "unconfigured" })
        if (!ok || !body?.credits) {
          return setState({ kind: "error", message: body?.error ?? "额度获取失败" })
        }
        setState({ kind: "ok", credits: body.credits as Credits })
      })
      .catch(() => alive && setState({ kind: "error", message: "额度获取失败" }))
    return () => {
      alive = false
    }
  }, [])

  const shell =
    "group mx-1 mb-2 block rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-foreground/20"

  if (state.kind === "loading") {
    return (
      <div className={shell}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">AI 服务额度</span>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        </div>
        <div className="mt-2 h-6 w-24 animate-pulse rounded bg-muted" />
      </div>
    )
  }

  // 没配密钥:直接给去处,别显示 0 让人以为余额用光了
  if (state.kind === "unconfigured") {
    return (
      <Link href="/settings" className={shell}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">AI 服务额度</span>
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
      <Link href="/settings" className={shell}>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">AI 服务额度</span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-1.5 text-[13px] text-destructive">{state.message}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">点此检查密钥配置</p>
      </Link>
    )
  }

  const { token, user } = state.credits
  // 显示「真正会先卡住你的那个数」。实测数据说明了为什么必须这么做:
  //   token 剩余 810,364 / user 剩余 29,559 —— 密钥额度远高于账户余额,能花的只有 29,559。
  // 把两个数并列(大字写余额、进度条写密钥剩余)会让人误判还有八十万可用。
  const keyIsBinding = !token.unlimited && token.remaining < user.remaining
  const spendable = keyIsBinding ? token.remaining : user.remaining
  // 只有「密钥额度是更紧的那一头」时,进度条才有意义——它的分母(已用+剩余)真实存在
  const tokenTotal = token.used + token.remaining
  const usedPct = keyIsBinding && tokenTotal > 0 ? Math.min(100, Math.round((token.used / tokenTotal) * 100)) : 0

  return (
    <Link href="/billing" className={shell}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">可用额度</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="mt-1 font-heading text-2xl font-semibold text-ink tabular-nums">{fmt(spendable)}</p>
      {keyIsBinding ? (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-vermilion" style={{ width: `${usedPct}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            受本密钥额度限制(已用 {usedPct}%)· 账户余额 {fmt(user.remaining)}
          </p>
        </>
      ) : (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          账户累计已用 {fmt(user.used)}
          {token.unlimited && " · 本密钥不限额"}
        </p>
      )}
    </Link>
  )
}
