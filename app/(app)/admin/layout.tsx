import type { ReactNode } from "react"
import { requireSession } from "@/lib/require-session"
import { isPlatformAdmin } from "@/lib/admin"

/// 管理区的统一闸门。
///
/// 为什么放在 layout 而不是每页各判一次:这一组页面(提示词 / 定价 / AI 服务)全都是
/// **平台级**的 —— 改一处影响所有工作区、所有人的账单。判断散在各页时,
/// 下次新增一个管理页就可能忘了加,而那种漏在 UI 上完全看不出来。
/// 一个 layout 罩住整棵子树,新页面自动就是受保护的。
///
/// ⚠️ 这只是 UI 门禁。**写操作的权限必须各自在 API 里再判一次** ——
/// 路由是能直接 curl 的,前端挡不住任何东西。
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireSession()

  if (!isPlatformAdmin(session.user.email)) {
    return (
      <div className="mx-auto max-w-lg py-24 text-center">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-ink">管理</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          这些是平台级配置(改一处影响所有人),仅管理员可见。
          需要权限的话,让管理员把你的邮箱加进{" "}
          <code className="rounded bg-accent px-1">ADMIN_EMAILS</code>。
        </p>
      </div>
    )
  }

  return <>{children}</>
}
