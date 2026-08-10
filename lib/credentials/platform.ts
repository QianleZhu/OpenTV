// 平台 AI 密钥的读写(server-only)。**全站一把**,管理员在 /admin/ai 配。
//
// 2026-08-10 从「每人一把 + 各烧自己额度」改过来的。原来那套的理由是「加入工作区
// 共享的是资产,不是花钱的能力」—— 这条原则**照旧成立**,只是实现换了:
// 现在花钱的能力是**积分**,积分本来就按人记,所以加入别人的工作区依然不会获得花钱的能力。
//
// 为什么存 DB 而不是 .env:改 .env 要重新部署,而这把 key 会换(轮换、额度用尽、换供应商)。
// 存 DB + 管理页 = 改完立即生效,和 PromptOverride / PricingOverride 同一套路子。
//
// 明文只出现在两个瞬间:管理员提交时(加密后立刻丢掉)、调用 AI 前解密。
// 库里、接口回包里、日志里都只有密文或尾 4 位。

import "server-only"

import type { AiCredentials } from "@/lib/ai/credentials"
import { decryptSecret, encryptSecret, secretHint } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db"

/// 目前只有 Evolink;以后接别家在这里加值
export const PROVIDER = "evolink" as const

/// 给管理页看的:有没有配、尾 4 位、可选覆盖项、谁什么时候改的。**绝不含明文 key**
export type PlatformCredentialView = {
  configured: boolean
  /// 掩码后的展示形态(sk-xxxxxxxx0Q8G):服务端拼好再下发,前端不做密钥格式判断。
  /// 中段固定 8 个 x —— 不按真实长度铺开,密钥长度也算敏感信息
  apiKeyMasked: string
  baseUrl: string
  chatBaseUrl: string
  chatModel: string
  updatedAt: string | null
}

const mask = (hint: string) => (hint ? `sk-xxxxxxxx${hint}` : "")

export async function getPlatformCredentialView(): Promise<PlatformCredentialView> {
  const row = await prisma.platformCredential.findUnique({ where: { provider: PROVIDER } })
  return {
    configured: Boolean(row),
    apiKeyMasked: mask(row?.apiKeyHint ?? ""),
    baseUrl: row?.baseUrl ?? "",
    chatBaseUrl: row?.chatBaseUrl ?? "",
    chatModel: row?.chatModel ?? "",
    updatedAt: row?.updatedAt.toISOString() ?? null,
  }
}

export type PlatformCredentialInput = {
  apiKey: string
  baseUrl?: string
  chatBaseUrl?: string
  chatModel?: string
}

export async function savePlatformCredential(
  input: PlatformCredentialInput,
  updatedById?: string,
): Promise<void> {
  const apiKey = input.apiKey.trim()
  if (!apiKey) throw new Error("API Key 不能为空")

  const data = {
    apiKeyCipher: encryptSecret(apiKey),
    apiKeyHint: secretHint(apiKey),
    baseUrl: input.baseUrl?.trim() || null,
    chatBaseUrl: input.chatBaseUrl?.trim() || null,
    chatModel: input.chatModel?.trim() || null,
    updatedById,
  }
  await prisma.platformCredential.upsert({
    where: { provider: PROVIDER },
    create: { provider: PROVIDER, ...data },
    update: data,
  })
}

/// 只改可选项(基址/默认模型),不动密钥 —— 管理页不重填 key 也能调这些
export async function updatePlatformOptions(
  input: { baseUrl?: string; chatBaseUrl?: string; chatModel?: string },
  updatedById?: string,
): Promise<void> {
  await prisma.platformCredential.update({
    where: { provider: PROVIDER },
    data: {
      baseUrl: input.baseUrl?.trim() || null,
      chatBaseUrl: input.chatBaseUrl?.trim() || null,
      chatModel: input.chatModel?.trim() || null,
      updatedById,
    },
  })
}

export async function deletePlatformCredential(): Promise<void> {
  await prisma.platformCredential.deleteMany({ where: { provider: PROVIDER } })
}

/// 解密取用(调用 AI 前)。没配就返回 null —— 上层据此告诉用户「管理员还没配」,
/// 而不是抛一个看不懂的错
export async function resolvePlatformCredentials(): Promise<AiCredentials | null> {
  const row = await prisma.platformCredential.findUnique({ where: { provider: PROVIDER } })
  if (!row) return null
  return {
    apiKey: decryptSecret(row.apiKeyCipher),
    ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
    ...(row.chatBaseUrl ? { chatBaseUrl: row.chatBaseUrl } : {}),
    ...(row.chatModel ? { chatModel: row.chatModel } : {}),
  }
}

/// 有没有配好(前端据此提示)
export async function platformKeyConfigured(): Promise<boolean> {
  return (await prisma.platformCredential.count({ where: { provider: PROVIDER } })) > 0
}


// ── 从停用的个人密钥迁移 ──
//
// 2026-08-10 把「每人一把 key」改成「全站一把」时,旧密钥还在 provider_credential 里
// (加密态)。**明文我们自己也看不到**,所以没法让管理员「重新抄一遍」——
// 他手上未必留着那串 key。给一个一键搬过来的入口,免得刚升级完全站都生成不了。
//
// 为什么是**按钮**而不是自动迁移:自动迁移等于「升级一下,某个人的私人密钥
// 悄悄变成了全站公用」。那是一个需要人点头的决定,不该由一次部署替他做。

/// 有没有可以导入的旧密钥,以及它属于谁(展示用)
export async function legacyKeyInfo(): Promise<{ available: boolean; email: string | null; hint: string }> {
  const row = await prisma.providerCredential.findFirst({
    where: { provider: PROVIDER },
    orderBy: { updatedAt: "desc" },
    select: { apiKeyHint: true, user: { select: { email: true } } },
  })
  return {
    available: Boolean(row),
    email: row?.user.email ?? null,
    hint: row?.apiKeyHint ?? "",
  }
}

/// 把旧的个人密钥搬成平台密钥。优先用**调用者自己**那把(他最清楚那是什么),
/// 没有就用最近更新过的一条。成功返回 true;没有可导入的返回 false
export async function importLegacyKey(callerUserId: string): Promise<boolean> {
  const row =
    (await prisma.providerCredential.findUnique({
      where: { userId_provider: { userId: callerUserId, provider: PROVIDER } },
    })) ??
    (await prisma.providerCredential.findFirst({
      where: { provider: PROVIDER },
      orderBy: { updatedAt: "desc" },
    }))
  if (!row) return false

  await savePlatformCredential(
    {
      apiKey: decryptSecret(row.apiKeyCipher),
      baseUrl: row.baseUrl ?? undefined,
      chatBaseUrl: row.chatBaseUrl ?? undefined,
      chatModel: row.chatModel ?? undefined,
    },
    callerUserId,
  )
  return true
}
