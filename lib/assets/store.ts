// 资产库数据访问:列表(素材库页面用)+ 从运行产物「提升」为资产(人工保存)。
// 生产传 prisma。资产 = 人工审查后保留下来的产物(source=promoted)或上传物(source=upload)。

export type AssetItem = {
  id: string
  kind: string
  url: string | null
  source: string
  createdAt: Date
}

/// 素材节点在运行触发时解析绑定用的最小投影(url 可能为空)
export type AssetRef = { id: string; kind: string; url: string | null }

export type AssetStoreDatabase = {
  asset: {
    findMany(args: unknown): Promise<AssetItem[]>
    findFirst(args: unknown): Promise<{ id: string } | AssetRef | null>
    create(args: unknown): Promise<{ id: string }>
    update(args: unknown): Promise<{ id: string }>
  }
}

/// 列出项目的资产(新的在前)
export function listProjectAssets(
  projectId: string,
  db: AssetStoreDatabase,
): Promise<AssetItem[]> {
  return db.asset.findMany({
    where: { projectId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, kind: true, url: true, source: true, createdAt: true },
  })
}

/// 按项目 + id 取单个素材(素材节点运行触发解析用);跨项目/已删返回 null
export function getProjectAsset(
  projectId: string,
  id: string,
  db: AssetStoreDatabase,
): Promise<AssetRef | null> {
  return db.asset.findFirst({
    where: { id, projectId, deletedAt: null },
    select: { id: true, kind: true, url: true },
  }) as Promise<AssetRef | null>
}

/// 把一次运行某节点的产物提升为资产(人工点「保存到素材库」)
export function createPromotedAsset(
  input: {
    projectId: string
    createdById: string
    kind: string
    url: string
    /// OSS 对象键(persist-artifacts 转存时写在产物上;非 OSS 产物退回用 url)
    storageKey: string
    runId: string
    nodeId: string
    contentObjectId: string | null
  },
  db: AssetStoreDatabase,
): Promise<{ id: string }> {
  return db.asset.create({
    data: {
      projectId: input.projectId,
      createdById: input.createdById,
      kind: input.kind,
      source: "promoted",
      url: input.url,
      storageKey: input.storageKey,
      promotedFromRunId: input.runId,
      promotedFromNodeId: input.nodeId,
      contentObjectId: input.contentObjectId,
    },
    select: { id: true },
  })
}

/// 用户上传的本地文件入库(source=upload)。文件已传到 OSS,这里只落一条资产记录。
export function createUploadedAsset(
  input: {
    projectId: string
    createdById: string
    /// image | video | audio | file
    kind: string
    url: string
    /// OSS 对象键
    storageKey: string
    mimeType?: string | null
    sizeBytes?: number | null
  },
  db: AssetStoreDatabase,
): Promise<{ id: string }> {
  return db.asset.create({
    data: {
      projectId: input.projectId,
      createdById: input.createdById,
      kind: input.kind,
      source: "upload",
      url: input.url,
      storageKey: input.storageKey,
      mimeType: input.mimeType ?? null,
      sizeBytes: input.sizeBytes ?? null,
    },
    select: { id: true },
  })
}

/// 从画布节点「保存到我的资产」:媒体已在 OSS(公读),不重传,直接落资产记录。
/// storageKey 从 URL 反推(公读 URL 的路径即对象键);同一 url 已存在则幂等返回原记录。
export async function saveNodeAsset(
  input: {
    projectId: string
    createdById: string
    kind: string // image | video | audio
    url: string
    mimeType?: string | null
    meta?: unknown
  },
  db: AssetStoreDatabase,
): Promise<{ id: string }> {
  const existing = (await db.asset.findFirst({
    where: { projectId: input.projectId, url: input.url, deletedAt: null },
    select: { id: true },
  })) as { id: string } | null
  if (existing) return existing

  let storageKey = input.url
  try {
    storageKey = new URL(input.url).pathname.replace(/^\/+/, "")
  } catch {
    /* 非标准 URL:直接用原串兜底 */
  }
  return db.asset.create({
    data: {
      projectId: input.projectId,
      createdById: input.createdById,
      kind: input.kind,
      source: "canvas", // 从画布节点保存
      url: input.url,
      storageKey,
      mimeType: input.mimeType ?? null,
      meta: (input.meta ?? undefined) as never,
    },
    select: { id: true },
  })
}

/// 软删除资产(先校验归属);不属于该项目返回 null。OSS 原始文件保留(软删可恢复)。
export async function deleteAsset(
  input: { projectId: string; id: string },
  db: AssetStoreDatabase,
  now: Date,
): Promise<{ id: string } | null> {
  const found = await db.asset.findFirst({
    where: { id: input.id, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null
  return db.asset.update({
    where: { id: input.id },
    data: { deletedAt: now },
    select: { id: true },
  })
}
