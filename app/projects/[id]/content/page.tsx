import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { listContentObjects } from "@/lib/content/store"
import { ContentLibrary } from "@/components/project/content-library"

export default async function ContentPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  // 访问权已由项目 layout 校验;这里读项目的内容对象清单
  await requireSession()
  const { id } = await params

  const items = await listContentObjects(id, prisma)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ContentLibrary
        projectId={id}
        initialItems={items.map((i) => ({ ...i, updatedAt: i.updatedAt.toISOString() }))}
      />
    </div>
  )
}
