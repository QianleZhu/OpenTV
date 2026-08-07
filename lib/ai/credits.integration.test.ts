// 真查 Evolink 额度(GET /v1/credits)。只读、不计费,但要真密钥,所以默认跳过。
// 跑法:RUN_CREDITS_IT=1 IT_ORG_ID=<organizationId> npm test -- credits.integration
//   不传 IT_ORG_ID 就取库里第一条 provider_credential 的组织。
// 凭证走线上同一条路(组织配置表里的 AES 密文,BETTER_AUTH_SECRET 解密),不读裸 key。

import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

// vitest 不自动加载 .env,手动灌入(要 DATABASE_URL + BETTER_AUTH_SECRET)
try {
  const raw = readFileSync(path.resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const enabled = process.env.RUN_CREDITS_IT === "1"

describe.skipIf(!enabled)("Evolink 额度查询(需 RUN_CREDITS_IT=1)", () => {
  it("返回 token 与 user 两级额度", async () => {
    const { prisma } = await import("@/lib/db")
    const { resolveAiCredentials } = await import("@/lib/credentials/store")
    const { runWithAiCredentials } = await import("@/lib/ai/credentials")
    const { getConfiguredProvider } = await import("./providers/registry")

    // 密钥是**用户级**的:随便挑一个配过密钥的人来查(本地就一个,线上取谁都行)
    const userId =
      process.env.IT_USER_ID ||
      (await prisma.providerCredential.findFirst({ select: { userId: true } }))?.userId
    if (!userId) throw new Error("库里没有任何 provider_credential,先在「设置 → AI 服务」填一个")

    const credentials = await resolveAiCredentials(userId)
    if (!credentials) throw new Error(`用户 ${userId} 没有可用凭证`)

    try {
      const credits = await runWithAiCredentials(credentials, () =>
        getConfiguredProvider()!.gateway().getCredits(),
      )
      console.log(
        `token: 剩余 ${credits.token.remaining} / 已用 ${credits.token.used} / 不限额=${credits.token.unlimited}\n` +
          `user : 剩余 ${credits.user.remaining} / 已用 ${credits.user.used}`,
      )
      // 只断言形状与非负——具体数字是账户状态,不该写死在测试里
      for (const n of [
        credits.token.remaining,
        credits.token.used,
        credits.user.remaining,
        credits.user.used,
      ]) {
        expect(Number.isFinite(n)).toBe(true)
        expect(n).toBeGreaterThanOrEqual(0)
      }
      expect(typeof credits.token.unlimited).toBe("boolean")
    } finally {
      await prisma.$disconnect().catch(() => {})
    }
  }, 60_000)
})
