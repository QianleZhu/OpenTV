"use client"

// 跨子树共享的极小外部 store:页面(如聊天分屏展开画布)可请求把左侧项目导航「收起」,
// 减少杂乱。ProjectRail 订阅它;聊天页在画布开合时设置它。用 useSyncExternalStore(与
// use-last-workflow 同法),SSR/首帧为 false(与服务端一致,不触发水合不匹配)。

import { useSyncExternalStore } from "react"

let collapsed = false
const listeners = new Set<() => void>()

/// 页面调用:请求收起(true)/恢复(false)左侧导航
export function setRailCollapsed(next: boolean): void {
  if (collapsed === next) return
  collapsed = next
  for (const listener of listeners) listener()
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

/// 组件读取:当前是否被页面请求收起
export function useRailCollapsed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => collapsed,
    () => false,
  )
}
