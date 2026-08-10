"use client"

// 积分余额的共享取数(侧边栏卡片与充值页都要用,别各写一份 fetch)。
//
// ⚠️ 2026-08-10 大改:**不再有「供应商额度」和「自带密钥」这两个概念**。
// 以前这里要同时表达两种钱(供应商那把密钥的 token/user 两级额度 + 我们的积分),
// 还要区分「用自己的 key」和「用平台的 key」。现在密钥全站一把、所有人一律走积分,
// 余额就是一个整数。删掉的东西不必找了:Credits 类型、spendableCredits、usedCredits、
// bindingSide、keyUsedPercent、own-key 状态。
//
// 三种状态,一个都不能糊:
//   loading      取数中
//   unconfigured **平台**没配密钥(不是用户的问题)→ 提示联系管理员
//   ok           显示积分余额
//   error        取数失败(**不是**余额为 0,别混)

import { useEffect, useState } from "react"

export type CreditsState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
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
          body: { configured?: boolean; balance?: number; error?: string } | null
        }) => {
          if (!ok) return setState({ kind: "error", message: body?.error ?? "余额获取失败" })
          if (body?.configured === false) return setState({ kind: "unconfigured" })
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
