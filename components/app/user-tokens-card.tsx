"use client"

import { useEffect, useState } from "react"
import { KeyRound } from "lucide-react"

type Grant = { id: string; scopes: string[]; createdAt: string }

const EXTRA_SCOPES: Record<string, string> = {
  "assets:read": "查看素材",
  "assets:upload": "上传素材",
  "skills:read": "读取组织技巧",
}

// 用户级 CLI / MCP 访问令牌管理卡：匹配用户本人，无需预先绑定单个 projectId。
export function UserTokensCard() {
  const url = "/api/account/tokens"
  const [items, setItems] = useState<Grant[]>([])
  const [level, setLevel] = useState("edit")
  const [extras, setExtras] = useState<string[]>(["assets:read", "skills:read"])
  const [token, setToken] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    fetch(url, { cache: "no-store" })
      .then(res => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((rows: Grant[]) => { if (alive) setItems(rows) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  async function refresh(method = "GET", id?: string) {
    setBusy(true)
    setError("")
    if (method === "POST") setToken("")
    try {
      if (method !== "GET") {
        const scopes = ["read", "edit", "delete"].slice(0, level === "read" ? 1 : level === "edit" ? 2 : 3)
        const response = await fetch(id ? `${url}?id=${encodeURIComponent(id)}` : url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: method === "POST" ? JSON.stringify({ scopes: [...scopes, ...extras] }) : undefined,
        })
        if (!response.ok) throw new Error()
        if (method === "POST") setToken((await response.json()).token)
      }
      const response = await fetch(url, { cache: "no-store" })
      if (!response.ok) throw new Error()
      setItems(await response.json())
    } catch {
      setError("无法更新访问令牌，请重试")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mb-5 rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-vermilion" />
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">CLI / MCP 访问令牌</h3>
      </div>
      <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
        绑定当前账户，无需预先指定项目 ID。凭此令牌可在 CLI 或 MCP 中查看你有权访问的任意项目，并按授权范围创建或删除项目、编辑画布。
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="授权范围"
          value={level}
          onChange={e => setLevel(e.target.value)}
          className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-ink"
        >
          <option value="read">只读（查看项目与画布）</option>
          <option value="edit">读写（可创建项目与编辑画布）</option>
          <option value="delete">完全控制（含删除项目与节点）</option>
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => void refresh("POST")}
          className="rounded-lg bg-ink px-4 py-1.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-50"
        >
          签发令牌
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {Object.entries(EXTRA_SCOPES).map(([key, name]) => (
          <label key={key} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={extras.includes(key)}
              onChange={e => setExtras(e.target.checked ? [...extras, key] : extras.filter(v => v !== key))}
            />
            {name}
          </label>
        ))}
      </div>
      {token && (
        <label className="mt-4 block text-xs text-ink">
          请立即复制到 <code className="rounded bg-accent px-1">OPENTV_TOKEN</code> 或运行 <code className="rounded bg-accent px-1">opentv login</code>，明文仅显示一次：
          <input
            readOnly
            value={token}
            onFocus={e => e.target.select()}
            className="mt-1.5 w-full rounded-lg border border-border bg-background p-2 font-mono text-xs"
          />
        </label>
      )}
      {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
      <div className="mt-4 divide-y divide-border">
        {items.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">暂未签发用户级令牌</p>
        ) : (
          items.map(item => (
            <div key={item.id} className="flex items-center gap-3 py-2.5 text-xs">
              <span className="text-muted-foreground">{new Date(item.createdAt).toLocaleString()}</span>
              <span className="rounded bg-accent px-2 py-0.5 text-ink">
                {item.scopes.includes("delete") ? "含删除" : item.scopes.includes("edit") ? "读写" : "只读"}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void refresh("DELETE", item.id)}
                className="ml-auto text-destructive hover:underline disabled:opacity-50"
              >
                撤销
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
