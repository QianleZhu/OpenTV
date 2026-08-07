import "server-only"

import { prisma } from "@/lib/db"
import { BUILTIN_SKILLS } from "./builtin"

// 把内置技巧种进一个工作区的技巧库。
//
// 幂等靠 (organizationId, builtinKey) 唯一约束,不靠「先查再插」——
// ensureOrgPresets 就是靠后者,并发下把 4 条预置技巧种成了 8 条。
//
// 每个工作区一份而不是全局一份:技巧库是工作区级共享内容,用户可以改、可以删。
// (资料库那边相反 —— 那是只读的平台内容,全局一份就够,见 lib/knowledge/store.ts。)

/// 进程内按工作区记一次,避免同一个工作区的并发请求重复打库
const seeded = new Map<string, Promise<void>>()

export function ensureBuiltinSkills(organizationId: string, createdById: string): Promise<void> {
  const cached = seeded.get(organizationId)
  if (cached) return cached
  const run = seedFor(organizationId, createdById).catch((e) => {
    seeded.delete(organizationId) // 失败就允许重试,否则这个进程永远种不上
    throw e
  })
  seeded.set(organizationId, run)
  return run
}

/// 仅测试用:清掉进程内缓存,让下一次调用真的再跑一轮
export function resetBuiltinSkillCache(): void {
  seeded.clear()
}

async function seedFor(organizationId: string, createdById: string): Promise<void> {
  for (const skill of BUILTIN_SKILLS) {
    const data = {
      name: skill.name,
      description: skill.description,
      whenToUse: skill.whenToUse,
      category: skill.category,
      body: skill.body,
      source: "builtin",
    }
    await prisma.promptSkill.upsert({
      where: {
        organizationId_builtinKey: { organizationId, builtinKey: skill.builtinKey },
      },
      create: { organizationId, createdById, builtinKey: skill.builtinKey, ...data },
      // 用户可能改过内置技巧的正文。**只补元数据,不覆盖 body** ——
      // 覆盖等于把人家的调整默默抹掉,而技巧正文正是这个产品让用户调的东西。
      //
      // 也**不动 deletedAt**:用户删掉的技巧就该留在删掉的状态。
      // (资料库那边相反,内置资料是只读的平台内容,重新种入会恢复。)
      update: {
        description: skill.description,
        whenToUse: skill.whenToUse,
        category: skill.category,
      },
    })
  }
}
