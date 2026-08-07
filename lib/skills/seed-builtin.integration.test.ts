// 技巧种入的端到端验证:全新工作区打开 /skills 应该就有内置技巧。
//   RUN_SKILLS_IT=1 npm test -- seed-builtin.integration
//
// 这条是为一个真实事故加的:种入原来只挂在 GET /api/skills 上,而 /skills 页面是
// 服务端组件、直接查库,从不调那个路由 —— 于是线上新工作区的技巧库一直是空的。
// 单测抓不到「谁调了谁」,所以这里至少把「种入本身在全新工作区上有效」钉住。
import { vi } from "vitest"
vi.mock("server-only", () => ({}))

import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { prisma } from "@/lib/db"
import { BUILTIN_SKILLS } from "./builtin"
import { ensureBuiltinSkills, resetBuiltinSkillCache } from "./seed-builtin"

const RUN = process.env.RUN_SKILLS_IT === "1"
const d = RUN ? describe : describe.skip

let orgId = ""
let userId = ""

d("内置技巧种入(真实数据库)", () => {
  beforeAll(async () => {
    const u = await prisma.user.create({
      data: { name: "skills-it", email: `skills-it-${Date.now()}@example.invalid` },
    })
    userId = u.id
    const o = await prisma.organization.create({ data: { name: "skills-it 工作区", type: "team" } })
    orgId = o.id
    resetBuiltinSkillCache()
  })

  afterAll(async () => {
    await prisma.promptSkill.deleteMany({ where: { organizationId: orgId } })
    await prisma.organization.deleteMany({ where: { id: orgId } })
    await prisma.user.deleteMany({ where: { id: userId } })
    await prisma.$disconnect()
  })

  it("全新工作区种一次:每条内置技巧都进去了", async () => {
    expect(await prisma.promptSkill.count({ where: { organizationId: orgId } })).toBe(0)
    await ensureBuiltinSkills(orgId, userId)
    const rows = await prisma.promptSkill.findMany({
      where: { organizationId: orgId },
      select: { builtinKey: true, category: true },
    })
    expect(rows).toHaveLength(BUILTIN_SKILLS.length)
    expect(new Set(rows.map((r) => r.builtinKey)).size).toBe(BUILTIN_SKILLS.length)
    // 分类必须落对 —— 落错会让技巧在按步骤过滤的选择器里看不见
    expect(new Set(rows.map((r) => r.category))).toEqual(new Set(BUILTIN_SKILLS.map((s) => s.category)))
  }, 30_000)

  it("再种不会重复(幂等靠 (organizationId, builtinKey) 唯一键)", async () => {
    resetBuiltinSkillCache()
    await ensureBuiltinSkills(orgId, userId)
    expect(await prisma.promptSkill.count({ where: { organizationId: orgId } })).toBe(
      BUILTIN_SKILLS.length,
    )
  }, 30_000)

  it("用户改过的正文不被覆盖,但元数据会补齐", async () => {
    const key = BUILTIN_SKILLS[0].builtinKey
    await prisma.promptSkill.updateMany({
      where: { organizationId: orgId, builtinKey: key },
      data: { body: "我自己改的正文", description: "旧描述" },
    })
    resetBuiltinSkillCache()
    await ensureBuiltinSkills(orgId, userId)
    const row = await prisma.promptSkill.findFirst({ where: { organizationId: orgId, builtinKey: key } })
    expect(row?.body).toBe("我自己改的正文") // 正文是用户在调的东西,不能默默抹掉
    expect(row?.description).toBe(BUILTIN_SKILLS[0].description) // 元数据跟着代码走
  })

  it("用户删掉的技巧不会复活", async () => {
    const key = BUILTIN_SKILLS[1].builtinKey
    await prisma.promptSkill.updateMany({
      where: { organizationId: orgId, builtinKey: key },
      data: { deletedAt: new Date() },
    })
    resetBuiltinSkillCache()
    await ensureBuiltinSkills(orgId, userId)
    const row = await prisma.promptSkill.findFirst({ where: { organizationId: orgId, builtinKey: key } })
    expect(row?.deletedAt).not.toBeNull()
  })
})
