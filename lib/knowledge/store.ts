import "server-only"

import { prisma } from "@/lib/db"
import { BUILTIN_DOCS } from "./registry"

// 资料库的读写。
//
// 内置文档(organizationId = null)按 slug **upsert** 种入 —— 幂等靠数据库的唯一约束,
// 不靠「先查再插」。ensureOrgPresets 就是靠先查再插,两个并发请求都查到「没有」,
// 于是本地种出了两套一模一样的预置技巧。唯一键让这件事在数据库层面不可能发生。

export type KnowledgeDocView = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  attribution: string
  source: string
  updatedAt: string
  /// 平台内置的不让改(改了下次种入会被覆盖,白改)
  editable: boolean
}

export type KnowledgeDocDetail = KnowledgeDocView & { body: string }

/// 进程内只种一次。列表接口每次请求都会调 ensureBuiltinDocs,不缓存的话
/// 并发请求会一起对**同一批 slug** 做 upsert,在 Postgres 里互相等行锁 ——
/// 实测三个并发就能把一轮种入拖过 5 秒。缓存的是 Promise 不是布尔值:
/// 第二个请求进来时第一轮可能还没跑完,让它 await 同一个 Promise,而不是另起一轮。
let seeding: Promise<void> | null = null

/// 把代码里的内置资料同步进库。改了正文重启进程(或部署)后生效,不会长出第二份。
///
/// 幂等有两层:进程内靠上面那个 Promise 缓存,跨进程靠 slug 的唯一约束。
/// 后者是真正的兜底 —— 多容器同时启动时,数据库层面就不允许出现第二份。
export function ensureBuiltinDocs(): Promise<void> {
  if (!seeding) {
    seeding = seedBuiltinDocs().catch((e) => {
      // 失败就把缓存清掉,下次请求重试;否则一次抖动会让这个进程永远没有内置资料
      seeding = null
      throw e
    })
  }
  return seeding
}

/// **仅测试用**:清掉进程内的种入缓存,让下一次调用真的再跑一轮。
/// 生产里不需要 —— 内置资料写在代码里,改了必然伴随新进程(重启/部署)。
export function resetBuiltinSeedCache(): void {
  seeding = null
}

async function seedBuiltinDocs(): Promise<void> {
  for (const doc of BUILTIN_DOCS) {
    const data = {
      title: doc.title,
      summary: doc.summary,
      category: doc.category,
      tags: doc.tags,
      body: doc.body,
      attribution: doc.attribution ?? "",
      sortOrder: doc.sortOrder,
      source: "builtin",
      organizationId: null,
      // 之前被隐藏过的内置文档,重新种入时恢复出来
      deletedAt: null,
    }
    await prisma.knowledgeDoc.upsert({
      where: { slug: doc.slug },
      create: { slug: doc.slug, ...data },
      update: data,
    })
  }
}

/// 列出这个工作区能看到的资料:平台内置 + 本工作区自己写的。不带正文(列表不需要)
export async function listKnowledgeDocs(organizationId: string): Promise<KnowledgeDocView[]> {
  await ensureBuiltinDocs()
  const rows = await prisma.knowledgeDoc.findMany({
    where: {
      deletedAt: null,
      OR: [{ organizationId: null }, { organizationId }],
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      category: true,
      tags: true,
      attribution: true,
      source: true,
      updatedAt: true,
    },
  })
  return rows.map((r) => ({
    ...r,
    updatedAt: r.updatedAt.toISOString(),
    editable: r.source !== "builtin",
  }))
}

/// 取一篇的全文。带 organizationId 是为了防止拿到别的工作区的私有资料
export async function getKnowledgeDoc(
  slug: string,
  organizationId: string,
): Promise<KnowledgeDocDetail | null> {
  const row = await prisma.knowledgeDoc.findFirst({
    where: {
      slug,
      deletedAt: null,
      OR: [{ organizationId: null }, { organizationId }],
    },
  })
  if (!row) return null
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    category: row.category,
    tags: row.tags,
    attribution: row.attribution,
    source: row.source,
    updatedAt: row.updatedAt.toISOString(),
    editable: row.source !== "builtin",
    body: row.body,
  }
}
