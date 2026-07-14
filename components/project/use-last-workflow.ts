"use client"

import { useSyncExternalStore } from "react"

// 前端持久化「上次用的工作流」:WorkflowSwitcher 写入 localStorage,导航链接读它直达上次那个,
// 免得进 /workflow(无 ?w)后被 client 重定向、二次拉后端 → 画布闪一下。
// useSyncExternalStore:SSR/水合首帧返回 null(与服务端一致,不触发水合不匹配),
// 水合后切到 localStorage 的真实值。localStorage 非响应式,故 subscribe 为空操作。

const subscribeNoop = () => () => {}

export function useLastWorkflowId(projectId: string): string | null {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      try {
        return localStorage.getItem(`inspira:lastWorkflow:${projectId}`)
      } catch {
        return null
      }
    },
    () => null,
  )
}
