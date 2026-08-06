import { requireSession } from "@/lib/require-session"
import { isPlatformAdmin } from "@/lib/admin"
import { listPromptStatuses } from "@/lib/prompts/store"
import { PromptsManager } from "@/components/app/prompts-manager"

/// 系统提示词管理页:代码默认值 + 运行时覆盖,改完立即生效(不用部署)。
/// 平台级配置 —— 只有 ADMIN_EMAILS 名单内的账号能改(生产 fail closed)。
export default async function PromptsPage() {
  const session = await requireSession()

  if (!isPlatformAdmin(session.user.email)) {
    return (
      <div className="mx-auto max-w-lg py-24 text-center">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-ink">系统提示词</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          这是平台级配置(改一处影响所有工作区),仅管理员可见。
          需要权限的话,让管理员把你的邮箱加进 <code className="rounded bg-accent px-1">ADMIN_EMAILS</code>。
        </p>
      </div>
    )
  }

  const prompts = await listPromptStatuses()
  return <PromptsManager initialPrompts={prompts} />
}
