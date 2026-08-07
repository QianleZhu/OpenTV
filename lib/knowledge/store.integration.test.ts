// 资料库种入的端到端验证。打真实的本地 Postgres,不花钱,默认跳过:
//   RUN_KNOWLEDGE_IT=1 npm test -- knowledge/store.integration
//
// 重点验的是**幂等**:内置资料靠 slug 唯一键 upsert,跑多少次都只有一份。
// 这条必须有测试盯着 —— ensureOrgPresets 用「先查再插」,并发下在本地种出了
// 两套一模一样的预置技巧,而且没人发现,直到查表才看出来。
import { vi } from "vitest"
vi.mock("server-only", () => ({}))

import { afterAll, describe, expect, it } from "vitest"
import { prisma } from "@/lib/db"
import { BUILTIN_DOCS } from "./registry"
import {
  ensureBuiltinDocs,
  getKnowledgeDoc,
  listKnowledgeDocs,
  resetBuiltinSeedCache,
} from "./store"

// 首轮种入要写十几篇长文,本地库冷启动时会慢一点;后续调用走进程内缓存,毫秒级
const FIRST_SEED_TIMEOUT = 30_000

const RUN = process.env.RUN_KNOWLEDGE_IT === "1"
const d = RUN ? describe : describe.skip

const SLUGS = BUILTIN_DOCS.map((b) => b.slug)

d("资料库(真实数据库)", () => {
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it("种一次:每篇内置资料都进库了", { timeout: FIRST_SEED_TIMEOUT }, async () => {
    await ensureBuiltinDocs()
    const rows = await prisma.knowledgeDoc.findMany({
      where: { slug: { in: SLUGS } },
      select: { slug: true, organizationId: true, source: true },
    })
    expect(rows).toHaveLength(BUILTIN_DOCS.length)
    // 内置资料不属于任何工作区 —— 属于了就只有那个工作区看得见
    expect(rows.every((r) => r.organizationId === null)).toBe(true)
    expect(rows.every((r) => r.source === "builtin")).toBe(true)
  })

  it("再种一次:行数不变(幂等靠唯一键,不靠「先查再插」)", async () => {
    const before = await prisma.knowledgeDoc.count({ where: { slug: { in: SLUGS } } })
    await ensureBuiltinDocs()
    await ensureBuiltinDocs()
    const after = await prisma.knowledgeDoc.count({ where: { slug: { in: SLUGS } } })
    expect(after).toBe(before)
    expect(after).toBe(BUILTIN_DOCS.length)
  })

  it("同一进程内第二次调用是空转 —— 内置资料写在代码里,不重启就不会变", async () => {
    const slug = SLUGS[0]
    await prisma.knowledgeDoc.update({ where: { slug }, data: { body: "临时改动" } })
    await ensureBuiltinDocs() // 缓存命中,不该有写入
    const row = await prisma.knowledgeDoc.findUnique({ where: { slug } })
    expect(row?.body).toBe("临时改动")
  })

  it("清掉缓存(= 新进程)后重新种入:覆盖回代码里的正文,不是新增一篇", async () => {
    const slug = SLUGS[0]
    resetBuiltinSeedCache()
    await ensureBuiltinDocs()
    const row = await prisma.knowledgeDoc.findUnique({ where: { slug } })
    expect(row?.body).toBe(BUILTIN_DOCS[0].body)
    expect(await prisma.knowledgeDoc.count({ where: { slug } })).toBe(1)
  })

  it("并发种入也不会种出第二份 —— 这正是 ensureOrgPresets 栽的地方", async () => {
    // 每个 Promise 前都清缓存,逼它们真的并发打库,验的是 slug 唯一约束这层兜底
    const runs = [1, 2, 3].map(() => {
      resetBuiltinSeedCache()
      return ensureBuiltinDocs()
    })
    await Promise.all(runs)
    const n = await prisma.knowledgeDoc.count({ where: { slug: { in: SLUGS } } })
    expect(n).toBe(BUILTIN_DOCS.length)
  }, FIRST_SEED_TIMEOUT)

  it("被隐藏(软删)过的内置资料,重新种入会恢复出来", async () => {
    const slug = SLUGS[0]
    await prisma.knowledgeDoc.update({ where: { slug }, data: { deletedAt: new Date() } })
    resetBuiltinSeedCache()
    await ensureBuiltinDocs()
    const row = await prisma.knowledgeDoc.findUnique({ where: { slug } })
    expect(row?.deletedAt).toBeNull()
  })

  it("列表:任何工作区都能看到全部内置资料,且内置的不可编辑", async () => {
    const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
    if (!org) throw new Error("本地库里没有组织,先注册一个账号")

    const docs = await listKnowledgeDocs(org.id)
    for (const slug of SLUGS) {
      expect(docs.find((d) => d.slug === slug), slug).toBeTruthy()
    }
    expect(docs.filter((d) => SLUGS.includes(d.slug)).every((d) => d.editable === false)).toBe(true)
  })

  it("详情:能取到全文;不存在的 slug 回 null(路由据此给 404)", async () => {
    const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
    if (!org) throw new Error("本地库里没有组织")

    const doc = await getKnowledgeDoc(SLUGS[0], org.id)
    expect(doc?.body.length).toBeGreaterThan(200)
    expect(await getKnowledgeDoc("no-such-doc-at-all", org.id)).toBeNull()
  })

  it("别的工作区的私有资料读不到", async () => {
    const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
    if (!org) throw new Error("本地库里没有组织")

    const other = await prisma.organization.create({ data: { name: "kb-it-临时组织", type: "team" } })
    try {
      await prisma.knowledgeDoc.create({
        data: {
          slug: "kb-it-private-doc",
          organizationId: other.id,
          title: "别人家的私有资料",
          body: "x".repeat(300),
          source: "user",
        },
      })
      // 站在 org 的视角,看不到 other 的私有资料
      expect(await getKnowledgeDoc("kb-it-private-doc", org.id)).toBeNull()
      // 站在 other 自己的视角,看得到
      expect(await getKnowledgeDoc("kb-it-private-doc", other.id)).toBeTruthy()
    } finally {
      await prisma.knowledgeDoc.deleteMany({ where: { slug: "kb-it-private-doc" } })
      await prisma.organization.delete({ where: { id: other.id } })
    }
  })
})
