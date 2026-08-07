// 资料库的端到端验证。打真实的本地 Postgres,不花钱,默认跳过:
//   RUN_KNOWLEDGE_IT=1 npm test -- knowledge/store.integration
//
// 重点验两件事:
//   ① 幂等 —— 靠 (organizationId, builtinKey) 唯一键,不靠「先查再插」。
//      ensureOrgPresets 用后者,并发下在本地把预置内容种了两套,没人发现。
//   ② 用户改过的内置资料**不会被后续部署覆盖**,除非显式「恢复默认」。
import { vi } from "vitest"
vi.mock("server-only", () => ({}))

import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { prisma } from "@/lib/db"
import { BUILTIN_DOCS } from "./registry"
import {
  createKnowledgeDoc,
  deleteKnowledgeDoc,
  ensureBuiltinDocs,
  getKnowledgeDoc,
  listKnowledgeDocs,
  resetBuiltinSeedCache,
  restoreKnowledgeDoc,
  updateKnowledgeDoc,
} from "./store"

const RUN = process.env.RUN_KNOWLEDGE_IT === "1"
const d = RUN ? describe : describe.skip

// 首轮种入要写十几篇长文,本地库冷启动会慢一点;之后走进程内缓存,毫秒级
const SEED_TIMEOUT = 30_000
const FIRST = BUILTIN_DOCS[0]

let orgId = ""
let userId = ""

d("资料库(真实数据库)", () => {
  beforeAll(async () => {
    // 自建临时工作区:不碰真实数据,跑完删干净
    const user = await prisma.user.create({
      data: { name: "kb-it", email: `kb-it-${Date.now()}@example.invalid` },
    })
    userId = user.id
    const org = await prisma.organization.create({ data: { name: "kb-it 工作区", type: "team" } })
    orgId = org.id
    resetBuiltinSeedCache()
  })

  afterAll(async () => {
    await prisma.knowledgeDoc.deleteMany({ where: { organizationId: orgId } })
    await prisma.organization.deleteMany({ where: { id: orgId } })
    await prisma.user.deleteMany({ where: { id: userId } })
    await prisma.$disconnect()
  })

  it(
    "种一次:每篇内置资料都进了这个工作区",
    async () => {
      await ensureBuiltinDocs(orgId, userId)
      const rows = await prisma.knowledgeDoc.findMany({
        where: { organizationId: orgId },
        select: { builtinKey: true, source: true },
      })
      expect(rows).toHaveLength(BUILTIN_DOCS.length)
      expect(rows.every((r) => r.source === "builtin")).toBe(true)
      expect(new Set(rows.map((r) => r.builtinKey)).size).toBe(BUILTIN_DOCS.length)
    },
    SEED_TIMEOUT,
  )

  it(
    "并发种入不会种出第二份 —— 这正是 ensureOrgPresets 栽的地方",
    async () => {
      const runs = [1, 2, 3].map(() => {
        resetBuiltinSeedCache() // 逼它们真的并发打库,验的是唯一约束这层兜底
        return ensureBuiltinDocs(orgId, userId)
      })
      await Promise.all(runs)
      expect(await prisma.knowledgeDoc.count({ where: { organizationId: orgId } })).toBe(
        BUILTIN_DOCS.length,
      )
    },
    SEED_TIMEOUT,
  )

  it("改过的内置资料,重新种入**一个字都不动**", async () => {
    await updateKnowledgeDoc(FIRST.slug, orgId, {
      title: "我自己改的标题",
      summary: "我自己改的摘要",
      category: "general",
      tags: ["我的标签"],
      body: "我自己写的正文".repeat(40),
    })

    resetBuiltinSeedCache()
    await ensureBuiltinDocs(orgId, userId)

    const doc = await getKnowledgeDoc(FIRST.slug, orgId)
    // 连标题标签都不能被「顺手纠正」—— 他改的可能正是标题
    expect(doc?.title).toBe("我自己改的标题")
    expect(doc?.tags).toEqual(["我的标签"])
    expect(doc?.customized).toBe(true)
  })

  it("恢复默认:改回出厂版本,自定义标记清掉", async () => {
    const restored = await restoreKnowledgeDoc(FIRST.slug, orgId)
    expect(restored?.title).toBe(FIRST.title)
    expect(restored?.body).toBe(FIRST.body)
    expect(restored?.customized).toBe(false)

    // 恢复之后又变回「跟着代码走」
    resetBuiltinSeedCache()
    await ensureBuiltinDocs(orgId, userId)
    expect((await getKnowledgeDoc(FIRST.slug, orgId))?.title).toBe(FIRST.title)
  })

  it("用户自建的资料没有出厂版本,恢复默认要拒绝", async () => {
    const mine = await createKnowledgeDoc(orgId, userId, {
      title: "my study notes",
      summary: "自己攒的",
      category: "general",
      tags: ["笔记"],
      body: "正文".repeat(60),
    })
    expect(await restoreKnowledgeDoc(mine.slug, orgId)).toBeNull()
  })

  it("中文标题也能生成可用的 slug(拼不出可读 slug 就回落到短串)", async () => {
    const doc = await createKnowledgeDoc(orgId, userId, {
      title: "全中文的标题没有拉丁字母",
      summary: "s",
      category: "general",
      tags: ["t"],
      body: "正文".repeat(60),
    })
    expect(doc.slug).toMatch(/^[a-z0-9-]+$/)
    // 能按这个 slug 取回来,说明 URL 真的可用
    expect(await getKnowledgeDoc(doc.slug, orgId)).toBeTruthy()
  })

  it("同名再建不会撞 slug(工作区内唯一)", async () => {
    const input = {
      title: "duplicate title",
      summary: "s",
      category: "general",
      tags: ["t"],
      body: "正文".repeat(60),
    }
    const a = await createKnowledgeDoc(orgId, userId, input)
    const b = await createKnowledgeDoc(orgId, userId, input)
    expect(a.slug).not.toBe(b.slug)
  })

  it("删掉内置资料后不会在下次种入时复活 —— 「我不要这篇」也是一种自定义", async () => {
    const target = BUILTIN_DOCS[1]
    expect(await deleteKnowledgeDoc(target.slug, orgId)).toBe(true)
    expect(await getKnowledgeDoc(target.slug, orgId)).toBeNull()

    resetBuiltinSeedCache()
    await ensureBuiltinDocs(orgId, userId)
    expect(await getKnowledgeDoc(target.slug, orgId)).toBeNull()
  })

  it("别的工作区的资料读不到、也改不到", async () => {
    const other = await prisma.organization.create({ data: { name: "kb-it 别人家", type: "team" } })
    try {
      const mine = await createKnowledgeDoc(orgId, userId, {
        title: "private note",
        summary: "s",
        category: "general",
        tags: ["t"],
        body: "正文".repeat(60),
      })
      expect(await getKnowledgeDoc(mine.slug, other.id)).toBeNull()
      // 带着别人的 organizationId 改,必须改不动
      expect(
        await updateKnowledgeDoc(mine.slug, other.id, {
          title: "被别人改了",
          summary: "s",
          category: "general",
          tags: ["t"],
          body: "x".repeat(60),
        }),
      ).toBeNull()
      expect(await deleteKnowledgeDoc(mine.slug, other.id)).toBe(false)
      expect((await getKnowledgeDoc(mine.slug, orgId))?.title).toBe("private note")
    } finally {
      await prisma.knowledgeDoc.deleteMany({ where: { organizationId: other.id } })
      await prisma.organization.delete({ where: { id: other.id } })
    }
  })

  it("列表按工作区隔离,且带上自定义标记", async () => {
    const docs = await listKnowledgeDocs(orgId, userId)
    expect(docs.length).toBeGreaterThan(0)
    expect(docs.every((doc) => typeof doc.customized === "boolean")).toBe(true)
  })
})
