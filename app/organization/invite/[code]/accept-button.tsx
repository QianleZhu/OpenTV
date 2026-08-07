"use client"

// 「接受邀请」。未登录时不直接调接口,先跳登录页并把本页地址塞进 ?redirect ——
// 登录完自动回到这条邀请上,用户不用再去翻聊天记录找链接。
//
// 服务端渲染时已经知道有没有会话了,但**客户端仍要处理 401**:页面可能开着放了很久,
// 会话在这期间过期了。两条路都通向同一个登录跳转。

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Loader2 } from "lucide-react"

export function AcceptInviteButton({ code, signedIn }: { code: string; signedIn: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function goLogin() {
    router.push(`/login?redirect=${encodeURIComponent(`/organization/invite/${code}`)}`)
  }

  async function accept() {
    if (!signedIn) return goLogin()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/organization/invite/${code}`, { method: "POST" })
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    if (res.status === 401) return goLogin()
    if (!res.ok) {
      setBusy(false)
      setError(data?.error ?? "加入失败，请稍后再试")
      return
    }
    setDone(true)
    // 活跃工作区已在服务端切好,整页跳转让侧边栏、项目列表全部按新工作区重新取数
    window.location.assign("/workspace")
  }

  return (
    <>
      <button
        onClick={() => void accept()}
        disabled={busy || done}
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {done && <Check className="h-4 w-4" />}
        {done ? "已加入，正在进入…" : signedIn ? "接受邀请" : "登录后加入"}
      </button>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
    </>
  )
}
