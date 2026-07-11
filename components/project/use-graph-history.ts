"use client"

// 画布撤销/重做:双栈快照历史。
// 在每个「离散操作」开始前拍快照(拖动开始、连线、增删节点、改配置),
// 撤销把当前态推进 future、弹出 past;重做相反。任何新操作清空 future。

import { useCallback, useRef } from "react"

const MAX_HISTORY = 100

export function useGraphHistory<T>(
  getState: () => T,
  applyState: (state: T) => void,
) {
  const past = useRef<T[]>([])
  const future = useRef<T[]>([])

  /// 在即将发生的修改「之前」调用
  const snapshot = useCallback(() => {
    past.current.push(getState())
    if (past.current.length > MAX_HISTORY) past.current.shift()
    future.current = []
  }, [getState])

  const undo = useCallback(() => {
    const previous = past.current.pop()
    if (previous === undefined) return
    future.current.push(getState())
    applyState(previous)
  }, [getState, applyState])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (next === undefined) return
    past.current.push(getState())
    applyState(next)
  }, [getState, applyState])

  return { snapshot, undo, redo }
}
