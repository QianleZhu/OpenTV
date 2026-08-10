"use client"

// 价目表的客户端取数 + 本地报价。
//
// 为什么要在客户端算,而不是每次问服务端:
// 视频节点上拖时长、换画质、换模型时,价格必须**当场**变 —— 15 秒 → 30 秒
// 从 1377 跳到 2754,用户一眼就懂「时长是要花钱的」。每改一下打一次接口既慢又抖。
//
// 表很小(十几个模型),整个会话取一次就够。**它只用于展示** ——
// 真正扣多少由服务端自己再算一遍,信任边界在那儿。

import { useEffect, useState } from "react"
import {
  defaultResolvedPricing,
  quoteImage,
  quoteVideo,
  type Quote,
  type ResolvedPricing,
} from "@/lib/pricing/quote"

/// 全会话共享一份:侧边栏、节点、抽屉都要用,各取各的会打出十几个请求
let cached: ResolvedPricing | null = null
let inflight: Promise<ResolvedPricing> | null = null

async function loadPricing(): Promise<ResolvedPricing> {
  if (cached) return cached
  inflight ??= fetch("/api/pricing", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("价目表获取失败"))))
    .then((table: ResolvedPricing) => {
      cached = table
      return table
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export function usePricing(): { table: ResolvedPricing; ready: boolean } {
  // 兜底用代码默认值:取数期间也能标出一个价,不会先闪一下空白再跳数字。
  // 线上有覆盖时会在拿到表之后自动纠正
  const [table, setTable] = useState<ResolvedPricing>(cached ?? defaultResolvedPricing())
  const [ready, setReady] = useState(cached !== null)

  useEffect(() => {
    if (cached) return
    let alive = true
    loadPricing()
      .then((t) => {
        if (!alive) return
        setTable(t)
        setReady(true)
      })
      .catch(() => {
        /* 取不到就用默认值标价,不把节点搞成错误态 */
      })
    return () => {
      alive = false
    }
  }, [])

  return { table, ready }
}

/// 视频报价(客户端便捷版)。参数不全时返回 null —— 调用方据此**不显示价格标签**,
/// 而不是显示 0(标 0 会让人以为免费)
export function useVideoQuote(input: {
  modelId?: string
  durationSec?: number
  /// **一定要传**:画质档之间差好几倍(Seedance 2.0 的 4K 是 480p 的 11 倍),
  /// 不传会回落到最贵那档,按钮上就会标出一个吓人的数字
  quality?: string
  /// 参考图张数(MiniMax H3 第 6 张起每张加钱)
  refImages?: number
}): Quote | null {
  const { table } = usePricing()
  if (!input.modelId || !input.durationSec) return null
  return quoteVideo(table, {
    modelId: input.modelId,
    durationSec: input.durationSec,
    quality: input.quality,
    refImages: input.refImages,
  })
}

/// 图片报价(客户端便捷版)
export function useImageQuote(input: { modelId?: string; count?: number }): Quote | null {
  const { table } = usePricing()
  if (!input.modelId) return null
  return quoteImage(table, { modelId: input.modelId, count: input.count })
}
