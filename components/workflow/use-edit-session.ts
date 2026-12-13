"use client"

// 剪辑稿保存队列。拖动提交后的新版本可以在一条请求进行时继续累积。
import { useEffect, useRef, useState } from "react"
import type { EditDoc } from "@/lib/workflow/edit-schema"
import type { SavedEdit } from "@/lib/workflow/edit-store"

type Status = "saved" | "pending" | "saving" | "error" | "conflict"
type Session = {
  latest: EditDoc
  saved: EditDoc
  revision: number
  pending: Promise<number | null> | null
  conflict: boolean
  boundary: EditDoc | null
  exporting: Promise<unknown> | null
}

// 切集、离开和导出共用 flush，取到的是最后一笔已保存的版本号。
export function useEditSession(projectId: string, episodeId: string) {
  const endpoint = `/api/projects/${projectId}/episodes/${episodeId}/edit`
  const [edit, setEdit] = useState<SavedEdit | null>(null)
  const [status, setStatus] = useState<Status>("saved")
  const [message, setMessage] = useState("")
  const session = useRef<Session | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const current = session.current
      if (current && current.latest !== current.saved) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener("beforeunload", beforeUnload)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener("beforeunload", beforeUnload)
    }
  }, [])

  // 首次打开由接口初始化，已有稿直接取数据库中的版本。
  async function open() {
    const response = await fetch(endpoint, { method: "POST" })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error ?? "无法打开剪辑稿")
    session.current = { latest: data.doc, saved: data.doc, revision: data.revision, pending: null, conflict: false, boundary: null, exporting: null }
    setStatus("saved")
    setMessage("")
    setEdit(data)
  }

  // 等待当前写入，期间有新操作时再提交最新一份稿。
  async function flush(): Promise<number | null> {
    clearTimeout(timer.current)
    const current = session.current
    if (!current || current.conflict) return null
    if (current.pending) return current.pending
    if ((current.boundary ?? current.latest) === current.saved) return current.revision
    const run = (async () => {
      setStatus("saving")
      try {
        while ((current.boundary ?? current.latest) !== current.saved) {
          const doc = current.boundary ?? current.latest
          const response = await fetch(endpoint, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: current.revision, doc }),
          })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) {
            current.conflict = response.status === 409
            throw new Error(data.error ?? "保存失败，请重试")
          }
          current.revision = data.revision
          current.saved = doc
        }
        setStatus(current.latest === current.saved ? "saved" : "pending")
        setMessage("")
        return current.revision
      } catch (error) {
        setStatus(current.conflict ? "conflict" : "error")
        setMessage(error instanceof Error ? error.message : "保存失败，请重试")
        return null
      } finally {
        current.pending = null
      }
    })()
    current.pending = run
    return run
  }

  // 只记录已完成的操作，连续操作合并成下一笔保存。
  function change(doc: EditDoc) {
    const current = session.current
    if (!current) return
    current.latest = doc
    clearTimeout(timer.current)
    if (current.conflict) return
    if (!current.pending && current.latest === current.saved) {
      setStatus("saved")
      setMessage("")
      return
    }
    if (!current.pending) setStatus("pending")
    timer.current = setTimeout(() => void flush(), 500)
  }

  // 等导出提交确认后再刷最新编辑，避免离开页面时丢失导出期间的新操作。
  async function saveAll() {
    await session.current?.exporting?.catch(() => undefined)
    return flush()
  }

  // 导出先固定点击时的稿件，保留后续编辑，直到服务器拿到该版本的快照。
  async function withSavedSnapshot<T>(submit: (revision: number) => Promise<T>) {
    const current = session.current
    if (!current || current.exporting) return null
    current.boundary = current.latest
    const task = (async () => {
      const revision = await flush()
      return revision === null ? null : submit(revision)
    })()
    current.exporting = task
    try {
      return await task
    } finally {
      const snapshotSaved = current.boundary === current.saved
      current.boundary = null
      current.exporting = null
      if (!current.conflict && snapshotSaved && current.latest !== current.saved) {
        timer.current = setTimeout(() => void flush(), 500)
      }
    }
  }

  // 已保存时退出，冲突或失败时仍停在当前编辑器。
  async function close() {
    if (await saveAll() === null) return
    session.current = null
    setEdit(null)
  }

  return { edit, status, message, open, flush: saveAll, change, close, withSavedSnapshot }
}
