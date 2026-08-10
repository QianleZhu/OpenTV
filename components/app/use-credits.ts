"use client"

// 额度状态的共享取数(侧边栏卡片与充值页都要用,别各写一份 fetch)。
//
// 五种状态都得能表达,一个都不能糊:
//   loading / unconfigured(两条路都不通)/ platform(走平台密钥,看我们的积分)
//   / error / ok(用自己的密钥,看供应商额度)
// 「没配密钥」不是错误,是正常状态——调用方据此提示,而不是显示 0。
//
// **platform 和 ok 是两种不同的钱,别糊成一个数字**:前者是我们的积分(1 分 = ¥0.01),
// 后者是用户自己账户在供应商那儿的额度。单位和归属都不同。

import { useEffect, useState } from "react"

export type Credits = {
  token: { remaining: number; used: number; unlimited: boolean }
  user: { remaining: number; used: number }
}

export type CreditsState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  /// 走平台密钥:花的是我们的积分
  | { kind: "platform"; balance: number }
  | { kind: "error"; message: string }
  /// 用自己的密钥:花的是他自己在供应商那儿的额度,我们不收积分
  | { kind: "ok"; credits: Credits }

// ── 口径:一切以 **apikey(token)维度** 为准 ──
// 我们的用量、消耗、额度都是围绕「这把密钥」的。user 那一级是整个 Evolink 账号的钱袋子,
// 只在一个地方有意义:它是可用额度的另一道上限(账上没钱,密钥额度再高也花不出去)。
// 所以「已用」永远取 token.used——user.used 是账号历史累计(实测 371 万),
// 跟这把密钥无关,拿它当「已用」会让人完全看错自己的消耗。

/// 真正能花的额度 = min(密钥剩余, 账户余额)。
/// 实测过一组数据:密钥剩余 810,364 而账户只剩 29,559——只看密钥会以为还有八十万可用。
/// 密钥不限额时,唯一约束就是账户余额。
export function spendableCredits(c: Credits): number {
  return c.token.unlimited ? c.user.remaining : Math.min(c.user.remaining, c.token.remaining)
}

/// 这把密钥已消耗多少(apikey 维度的「已用」)
export function usedCredits(c: Credits): number {
  return c.token.used
}

/// 哪一头是先卡住你的那道闸。account = 账上钱不够(此时可用额度低于密钥剩余,要说明原因)
export function bindingSide(c: Credits): "key" | "account" {
  if (c.token.unlimited) return "account"
  return c.token.remaining <= c.user.remaining ? "key" : "account"
}

/// 本密钥额度的消耗比例。分母(已用 + 剩余)= 这把密钥的总额度,真实存在;
/// 不限额的密钥没有分母,返回 null——调用方据此不画进度条,而不是画一根假的。
export function keyUsedPercent(c: Credits): number | null {
  if (c.token.unlimited) return null
  const total = c.token.used + c.token.remaining
  if (total <= 0) return null
  return Math.min(100, Math.round((c.token.used / total) * 100))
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
      .then(({ ok, body }: { ok: boolean; body: { configured?: boolean; mode?: string; balance?: number; credits?: Credits; error?: string } | null }) => {
        if (body?.configured === false) return setState({ kind: "unconfigured" })
        if (body?.mode === "credits") {
          return setState({ kind: "platform", balance: body.balance ?? 0 })
        }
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
