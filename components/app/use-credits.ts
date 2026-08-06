"use client"

// 额度状态的共享取数(侧边栏卡片与充值页都要用,别各写一份 fetch)。
//
// 四种状态都得能表达,一个都不能糊:加载中 / 没配密钥 / 查询失败 / 正常。
// 「没配密钥」不是错误,是正常状态——调用方据此提示去「设置 → AI 服务」,而不是显示 0。

import { useEffect, useState } from "react"

export type Credits = {
  token: { remaining: number; used: number; unlimited: boolean }
  user: { remaining: number; used: number }
}

export type CreditsState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string }
  | { kind: "ok"; credits: Credits }

/// 真正能花的额度 = min(账户余额, 这把密钥的剩余)。
/// 实测过一组数据:密钥剩余 810,364 而账户只剩 29,559——只看密钥会以为还有八十万可用。
/// 密钥不限额时,唯一约束就是账户余额。
export function spendableCredits(c: Credits): number {
  return c.token.unlimited ? c.user.remaining : Math.min(c.user.remaining, c.token.remaining)
}

/// 密钥额度是否比账户余额更紧(是的话它才是那道会先卡住你的闸)
export function keyIsBinding(c: Credits): boolean {
  return !c.token.unlimited && c.token.remaining < c.user.remaining
}

/// 额度是小数(如 99416.4429),展示取整——小数位对余额判断没有意义
export const fmtCredits = (n: number) => Math.round(n).toLocaleString()

export function useCredits() {
  const [state, setState] = useState<CreditsState>({ kind: "loading" })
  // 重取靠改 nonce 触发 effect,而不是在 effect 里直接调一个会 setState 的 async 函数
  // ——后者会被 react-hooks/set-state-in-effect 拦下(静态分析看不穿 await 之后才 setState)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const ac = new AbortController()
    fetch("/api/credits", { cache: "no-store", signal: ac.signal })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(({ ok, body }: { ok: boolean; body: { configured?: boolean; credits?: Credits; error?: string } | null }) => {
        if (body?.configured === false) return setState({ kind: "unconfigured" })
        if (!ok || !body?.credits) {
          return setState({ kind: "error", message: body?.error ?? "额度获取失败" })
        }
        setState({ kind: "ok", credits: body.credits })
      })
      .catch((e: Error) => {
        if (e?.name !== "AbortError") setState({ kind: "error", message: "额度获取失败" })
      })
    return () => ac.abort()
  }, [nonce])

  /// 手动重取(充值后想立刻看变化;注意服务端有 60s 缓存,可能还是旧值)
  return { state, reload: () => setNonce((n) => n + 1) }
}
