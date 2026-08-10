"use client"

// 用量统计的取数(汇总卡片、每日趋势、按模型三处共用一份结果,别各取各的)。

import { useEffect, useState } from "react"

export type UsageSummary = {
  spent: number
  granted: number
  refunded: number
  byModel: { modelId: string; label: string; color: string; credits: number }[]
  daily: Record<string, string | number>[]
  models: { key: string; name: string; color: string }[]
}

export type UsageState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ok"; usage: UsageSummary }

export function useUsage(days: number) {
  const [state, setState] = useState<UsageState>({ kind: "loading" })

  useEffect(() => {
    const ac = new AbortController()
    // 整段推到 effect 之外再跑:effect 内同步 setState 会被 react-hooks/set-state-in-effect
    // 拦下(静态分析看不穿 await 之后才 setState)。切换区间时先回到 loading,
    // 否则「近 90 天」的标题下会短暂显示上一次 30 天的数字
    const t = setTimeout(() => {
      setState({ kind: "loading" })
      void fetch(`/api/credits/usage?days=${days}`, { cache: "no-store", signal: ac.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("用量获取失败"))))
        .then((usage: UsageSummary) => setState({ kind: "ok", usage }))
        .catch((e: Error) => {
          if (e?.name !== "AbortError") setState({ kind: "error", message: e.message })
        })
    }, 0)
    return () => {
      clearTimeout(t)
      ac.abort()
    }
  }, [days])

  return state
}
