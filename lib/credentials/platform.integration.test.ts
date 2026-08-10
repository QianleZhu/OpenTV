// 平台密钥的真库验证:加解密往返、只改可选项不动 key、从停用的个人密钥导入。
// **不花一分钱、不碰任何模型**,只打本地 Postgres。
//   RUN_PLATFORM_KEY_IT=1 npm test -- credentials/platform.integration
//
// ⚠️ platform_credential 只有一行(provider 是主键),所以这个测试会动到**真实的那一行**。
// 因此 beforeAll 先把它整行快照下来,afterAll 原样还回去 —— 跑完这个测试不该让本地
// 突然生成不了东西。

import { readFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

// vitest 不自动加载 .env(要 DATABASE_URL + BETTER_AUTH_SECRET)
try {
  const raw = readFileSync(path.resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const enabled = process.env.RUN_PLATFORM_KEY_IT === "1"

describe.skipIf(!enabled)("平台密钥(需 RUN_PLATFORM_KEY_IT=1)", () => {
  const createdUsers: string[] = []
  /// 真实那一行的快照(可能是 null = 本来没配)
  let snapshot: Record<string, unknown> | null = null

  async function db() {
    const { prisma } = await import("@/lib/db")
    return prisma
  }

  beforeAll(async () => {
    const prisma = await db()
    const row = await prisma.platformCredential.findUnique({ where: { provider: "evolink" } })
    snapshot = row ? { ...row } : null
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })
  })

  afterAll(async () => {
    const prisma = await db()
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })
    if (snapshot) {
      const rest = { ...snapshot }
      delete rest.updatedAt // @updatedAt 是自动列,create 时不接受
      await prisma.platformCredential.create({ data: rest as never })
    }
    if (createdUsers.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUsers } } })
    }
    await prisma.$disconnect().catch(() => {})
  })

  it("保存 → 解密取回,拿到的是原文;页面只看到尾 4 位", async () => {
    const { savePlatformCredential, getPlatformCredentialView, resolvePlatformCredentials } =
      await import("./platform")

    await savePlatformCredential({ apiKey: "sk-it-platform-TEST1234", chatModel: "gpt-5.6" })

    const resolved = await resolvePlatformCredentials()
    expect(resolved?.apiKey).toBe("sk-it-platform-TEST1234")
    expect(resolved?.chatModel).toBe("gpt-5.6")

    const view = await getPlatformCredentialView()
    expect(view.configured).toBe(true)
    expect(view.apiKeyMasked).toBe("sk-xxxxxxxx1234")
    // 回包里**绝不能**出现明文
    expect(JSON.stringify(view)).not.toContain("sk-it-platform-TEST1234")
  })

  it("只改可选项时不动密钥 —— 页面上密钥框显示的是掩码,不该因为「没重填」就被清掉", async () => {
    const { savePlatformCredential, updatePlatformOptions, resolvePlatformCredentials } =
      await import("./platform")

    await savePlatformCredential({ apiKey: "sk-it-keep-ABCD" })
    await updatePlatformOptions({ chatModel: "claude-opus-5", baseUrl: "https://example.invalid" })

    const resolved = await resolvePlatformCredentials()
    expect(resolved?.apiKey).toBe("sk-it-keep-ABCD") // 还在
    expect(resolved?.chatModel).toBe("claude-opus-5")
    expect(resolved?.baseUrl).toBe("https://example.invalid")
  })

  it("没配时 resolve 返回 null(不抛错)—— 上层据此说「平台还没配」", async () => {
    const prisma = await db()
    const { resolvePlatformCredentials, platformKeyConfigured } = await import("./platform")
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })

    expect(await resolvePlatformCredentials()).toBeNull()
    expect(await platformKeyConfigured()).toBe(false)
  })

  it("从停用的个人密钥导入:优先用**调用者自己**那把", async () => {
    const prisma = await db()
    const { encryptSecret } = await import("@/lib/crypto/secret")
    const { importLegacyKey, legacyKeyInfo, resolvePlatformCredentials } = await import("./platform")
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })

    async function makeUserWithKey(tag: string, key: string) {
      const id = `it-plat-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      await prisma.user.create({
        data: { id, name: "平台密钥测试", email: `${id}@example.invalid`, emailVerified: false },
      })
      createdUsers.push(id)
      await prisma.providerCredential.create({
        data: {
          userId: id,
          provider: "evolink",
          apiKeyCipher: encryptSecret(key),
          apiKeyHint: key.slice(-4),
        },
      })
      return id
    }

    // 先建「别人的」,再建「我的」—— 若实现只按 updatedAt 取最新,这两条顺序会暴露问题
    const other = await makeUserWithKey("other", "sk-it-other-OTHR")
    const me = await makeUserWithKey("me", "sk-it-mine-MINE")

    const info = await legacyKeyInfo()
    expect(info.available).toBe(true)

    expect(await importLegacyKey(me)).toBe(true)
    expect((await resolvePlatformCredentials())?.apiKey).toBe("sk-it-mine-MINE")

    // 换成一个自己没有旧 key 的管理员 → 回落到最近更新的那条(此处是 me 那把)
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })
    const noKeyAdmin = `it-plat-nokey-${Date.now()}`
    await prisma.user.create({
      data: {
        id: noKeyAdmin,
        name: "无旧密钥的管理员",
        email: `${noKeyAdmin}@example.invalid`,
        emailVerified: false,
      },
    })
    createdUsers.push(noKeyAdmin)
    expect(await importLegacyKey(noKeyAdmin)).toBe(true)
    expect((await resolvePlatformCredentials())?.apiKey).toMatch(/^sk-it-(mine|other)-/)

    // 清掉这两条测试用的旧密钥(用户删掉时会级联,但这里显式一点)
    await prisma.providerCredential.deleteMany({ where: { userId: { in: [other, me] } } })
  })

  it("没有旧密钥可导入时返回 false,不写出一个空密钥", async () => {
    const prisma = await db()
    const { importLegacyKey, platformKeyConfigured } = await import("./platform")
    await prisma.platformCredential.deleteMany({ where: { provider: "evolink" } })

    const count = await prisma.providerCredential.count({ where: { provider: "evolink" } })
    if (count > 0) return // 本地真有旧密钥,这条跳过(不删用户的真实数据)

    expect(await importLegacyKey("someone")).toBe(false)
    expect(await platformKeyConfigured()).toBe(false)
  })
})
