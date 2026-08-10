"use client"

// 积分余额的共享取数(侧边栏卡片与充值页都要用,别各写一份 fetch)。
//
// ⚠️ 2026-08-10 大改:**不再有「供应商额度」这个概念**。
// 以前这里要同时表达两种钱——Evolink 那把密钥的额度(token/user 两级、还有个
// 「哪一头先卡住你」的判断)和我们的积分。三类调用全部接进积分之后,那一整套
// 都没有意义了:余额就是一个整数。删掉的东西不必找了:Credits 类型、spendableCredits、
// usedCredits、bindingSide、keyUsedPercent。
//
// 四种状态,一个都不能糊:
//   loading      取数中
//   unconfigured 两条路都不通(自己的密钥没配、平台密钥也没开)→ 提示去设置页
//   own-key      绑了自己的密钥 → 烧他自己的额度,我们不计积分,也不显示余额
//   ok           走平台密钥 → 显示积分
//   error        取数失败(**不是**余额为 0,别混)

import { useEffect, useState } from "react"

export type CreditsState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "own-key" }
  | { kind: "ok"; balance: number }
  | { kind: "error"; message: string }

/// 积分 → 展示文案(千位分隔)
export const fmtCredits = (n: number) => Math.round(n).toLocaleString("zh-CN")

/// 积分 → 「¥x.xx」。1 积分 = ¥0.01,让数字和真钱挂上钩
export const creditsToYuan = (n: number) => (n * 0.01).toFixed(2)

export function useCredits() {
  const [state, setState] = useState<CreditsState>({ kind: "loading" })
  // 重取靠改 nonce 触发 effect,而不是在 effect 里直接调一个会 setState 的 async 函数
  // ——后者会被 react-hooks/set-state-in-effect 拦下(静态分析看不穿 await 之后才 setState)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const ac = new AbortController()
    fetch("/api/credits", { cache: "no-store", signal: ac.signal })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(
        ({
          ok,
          body,
        }: {
          ok: boolean
          body: { configured?: boolean; mode?: string; balance?: number; error?: string } | null
        }) => {
          if (!ok) return setState({ kind: "error", message: body?.error ?? "余额获取失败" })
          if (body?.configured === false) return setState({ kind: "unconfigured" })
          if (body?.mode === "own-key") return setState({ kind: "own-key" })
          setState({ kind: "ok", balance: body?.balance ?? 0 })
        },
      )
      .catch((e: Error) => {
        if (e?.name !== "AbortError") setState({ kind: "error", message: "余额获取失败" })
      })
    return () => ac.abort()
  }, [nonce])

  /// 手动重取(生成完/充值后想立刻看变化)
  return { state, reload: () => setNonce((n) => n + 1) }
}
