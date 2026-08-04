"use client"

// 消费 NDJSON 流的通用 hook:发请求、按行切流(半行留缓冲)、可中止。
// 目前只有制作(/generate)在用,但任何吐「一行一个 JSON 事件」的端点都能直接复用。
//
// 事件不在这里解释:调用方给 onEvent,拿到的是解析好的对象。
// 这层只负责三件事:发请求、按行切流(半行留缓冲)、可中止。
import { useCallback, useEffect, useRef, useState } from "react"

export interface NdjsonRun {
  running: boolean
  start: (url: string, body: unknown, onEvent: (event: never) => void) => Promise<void>
  stop: () => void
}

export function useNdjsonRun(): NdjsonRun {
  const [running, setRunning] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  // 组件卸载(比如切集)时中止读取。服务端设计上会把管线跑完并落库,
  // 中止只是客户端不再看 —— 钱不会白花。
  useEffect(() => () => abortRef.current?.abort(), [])

  const stop = useCallback(() => abortRef.current?.abort(), [])

  const start = useCallback(
    async (url: string, body: unknown, onEvent: (event: never) => void) => {
      if (abortRef.current) return // 已有一条在跑,不并发
      const controller = new AbortController()
      abortRef.current = controller
      setRunning(true)

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        })

        if (!res.ok || !res.body) {
          const err = (await res.json().catch(() => ({}))) as { error?: string }
          onEvent({
            type: "error",
            message: err.error ?? `请求失败(HTTP ${res.status})`,
          } as never)
          return
        }

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""

        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          buffer += decoder.decode(chunk.value, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() ?? "" // 跨 chunk 的半行留着,下一块拼上 —— 流式解析最常见的坑
          for (const raw of lines) {
            if (!raw.trim()) continue
            try {
              onEvent(JSON.parse(raw) as never)
            } catch {
              // 坏行跳过,别让一行脏数据打断整条流
            }
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          onEvent({
            type: "error",
            message: error instanceof Error ? error.message : "连接中断",
          } as never)
        }
      } finally {
        setRunning(false)
        abortRef.current = null
      }
    },
    [],
  )

  return { running, start, stop }
}
