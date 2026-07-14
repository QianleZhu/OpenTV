import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { listProjectAssets } from "@/lib/assets/store"
import { AssetGallery } from "@/components/project/asset-gallery"

export default async function AssetsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  // 访问权已由项目 layout 校验;这里读项目真实资产(人工保存 / 上传)
  await requireSession()
  const { id } = await params

  const assets = await listProjectAssets(id, prisma)

  return (
    <AssetGallery
      projectId={id}
      assets={assets.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() }))}
    />
  )
}
