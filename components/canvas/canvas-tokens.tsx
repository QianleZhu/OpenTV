"use client"

import { useState } from "react"
import { KeyRound } from "lucide-react"

type Grant = { id: string; scopes: string[]; createdAt: string }

// 项目授权面板只在签发时显示完整令牌。
export function CanvasTokens({ projectId }: { projectId: string }) {
  const url = `/api/projects/${projectId}/canvas/tokens`
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Grant[]>([])
  const [level, setLevel] = useState("read")
  const [extras, setExtras] = useState<string[]>([])
  const [token, setToken] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  // 变更后重新读取当前用户的有效授权。
  async function refresh(method = "GET", id?: string) {
    setBusy(true)
    setError("")
    setToken("")
    try {
      if (method !== "GET") {
        const scopes = ["read", "edit", "delete"].slice(0, level === "read" ? 1 : level === "edit" ? 2 : 3)
        const response = await fetch(id ? url + "?id=" + id : url, {
          method, headers: { "Content-Type": "application/json" },
          body: method === "POST" ? JSON.stringify({ scopes: [...scopes, ...extras] }) : undefined,
        })
        if (!response.ok) throw new Error()
        if (method === "POST") setToken((await response.json()).token)
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error()
      setItems(await response.json())
    } catch {
      setError("无法更新项目授权，请重试")
    } finally {
      setBusy(false)
    }
  }

  return <div className="relative">
    <button type="button" aria-label="CLI 项目授权" aria-expanded={open}
      className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"
      onClick={() => {
        if (!open) void refresh()
        else setToken("")
        setOpen(!open)
      }}><KeyRound className="size-4" /></button>
    {open && <section className="absolute top-10 left-0 w-80 space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-ink shadow-lg">
      <h2 className="font-medium">CLI 项目授权</h2>
      <p className="break-all text-xs text-muted-foreground">项目 ID　{projectId}</p>
      <div className="flex gap-2">
        <select aria-label="授权范围" value={level} onChange={e => setLevel(e.target.value)} className="grow rounded-md border border-border bg-card p-1">
          <option value="read">只读</option><option value="edit">读取和编辑</option><option value="delete">读取、编辑和删除</option>
        </select>
        <button disabled={busy} className="rounded-md bg-ink px-3 text-card" onClick={() => void refresh("POST")}>签发</button>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries({ "assets:read": "查看素材", "assets:upload": "上传素材", "skills:read": "读取组织技巧" }).map(([key, name]) =>
          <label className="flex items-center gap-1" key={key}>
            <input type="checkbox" checked={extras.includes(key)} onChange={e => setExtras(e.target.checked
              ? [...extras, key] : extras.filter(value => value !== key))} />{name}
          </label>)}
      </div>
      {token && <label className="block text-xs">复制到 OPENTV_TOKEN，仅显示一次
        <input readOnly value={token} onFocus={e => e.target.select()} className="mt-2 w-full rounded border border-border p-2" />
      </label>}
      {error && <p role="alert" className="text-vermilion">{error}</p>}
      <div className="max-h-48 overflow-auto">
        {items.map(item => <div key={item.id} className="flex items-center gap-2 border-t border-border py-2 text-xs">
          <span>{new Date(item.createdAt).toLocaleString()}</span>
          <span>{item.scopes.includes("delete") ? "可删除" : item.scopes.includes("edit") ? "可编辑" : "只读"}</span>
          <button className="ml-auto text-vermilion" disabled={busy} onClick={() => void refresh("DELETE", item.id)}>撤销</button>
        </div>)}
      </div>
    </section>}
  </div>
}
