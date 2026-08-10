import { listPromptStatuses } from "@/lib/prompts/store"
import { PromptsManager } from "@/components/app/prompts-manager"

/// 系统提示词管理页:代码默认值 + 运行时覆盖,改完立即生效(不用部署)。
/// 权限由 app/(app)/admin/layout.tsx 统一把关(ADMIN_EMAILS,生产 fail closed)。
export default async function PromptsPage() {
  const prompts = await listPromptStatuses()
  return <PromptsManager initialPrompts={prompts} />
}
