"use client"

// 侧边栏顶部的工作区切换器。
//
// 「活跃工作区」决定侧边栏往下看到的一切:项目、技巧库、素材、AI 密钥。所以它得摆在
// 品牌下面第一眼的位置 —— 用户加入别人的工作区之后,第一件想确认的事就是「我现在在哪」。
//
// 取数失败(离线、会话过期)时整块**不渲染**:侧边栏导航比这个重要,不该被它拖挂。

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Building2, Check, ChevronsUpDown, Settings2 } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { ROLE_META, type OrgRole } from "@/lib/organization/roles"

type Org = { id: string; name: string; role: OrgRole; memberCount: number }

export function OrgSwitcher() {
  const [orgs, setOrgs] = useState<Org[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch("/api/organization", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { organizations?: Org[]; activeId?: string | null } | null) => {
        if (!alive || !d?.organizations) return
        setOrgs(d.organizations)
        setActiveId(d.activeId ?? d.organizations[0]?.id ?? null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const close = useCallback(() => setOpen(false), [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, close])

  async function switchTo(id: string) {
    if (id === activeId) return setOpen(false)
    setSwitching(id)
    const res = await fetch("/api/organization", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: id }),
    })
    if (!res.ok) return setSwitching(null)
    // 整页刷新:项目列表、技巧库、额度卡片全部按新工作区重新取数,
    // 逐个 refetch 容易漏掉一两处,留下上一个工作区的残影
    window.location.assign("/workspace")
  }

  if (!orgs || orgs.length === 0) return null
  const active = orgs.find((o) => o.id === activeId) ?? orgs[0]

  return (
    <div className="relative px-3 pb-1">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-accent/60"
      >
        <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{active.name}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {ROLE_META[active.role].label} · {active.memberCount} 人
          </span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={close} />
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="absolute left-3 right-3 top-full z-50 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg"
            >
              {orgs.map((o) => (
                <button
                  key={o.id}
                  onClick={() => void switchTo(o.id)}
                  disabled={switching !== null}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">{o.name}</span>
                    <span className="block text-[11px] text-muted-foreground">{ROLE_META[o.role].label}</span>
                  </span>
                  {o.id === active.id && <Check className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
                </button>
              ))}
              <div className="my-1 h-px bg-border" />
              <Link
                href="/organization"
                onClick={close}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <Settings2 className="h-3.5 w-3.5" />
                管理成员与邀请
              </Link>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
