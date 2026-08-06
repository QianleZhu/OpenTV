import type { AiCredentials } from "@/lib/ai/credentials"
import { decryptSecret, encryptSecret, secretHint } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db"

// 组织级第三方服务凭证的读写。
//
// 明文 key 只出现在两个瞬间:用户提交时(加密后立刻丢掉明文)、调用 AI 前解密。
// 其余时候库里、接口回包里、日志里都只有密文或尾 4 位掩码。

/// 目前只有 Evolink;以后接别家在这里加值,页面按这个清单渲染
export const PROVIDERS = ["evolink"] as const
export type ProviderName = (typeof PROVIDERS)[number]

export function isProviderName(value: unknown): value is ProviderName {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value)
}

/// 给页面看的:有没有配、尾 4 位、可选覆盖项、谁什么时候改的。绝不含明文 key
export type ProviderCredentialView = {
  provider: ProviderName
  configured: boolean
  apiKeyHint: string
  /// 掩码后的展示形态(sk-xxxxxxxx0Q8G):**服务端拼好**再下发,前端不做任何密钥格式判断。
  /// 中段固定 8 个 x——不按真实长度铺开,密钥长度也算敏感信息。未配置时为空串。
  apiKeyMasked: string
  baseUrl: string
  chatBaseUrl: string
  chatModel: string
  updatedAt: string | null
}

/// 库里只存尾 4 位(apiKeyHint),掩码在下发时现拼。前缀写死 sk-:当前供应商的密钥
/// 全是这个形态,而且历史行没存过前缀,想「还原真实前缀」已经不可能——别假装能。
const maskKey = (hint: string) => (hint ? `sk-xxxxxxxx${hint}` : "")

export type ProviderCredentialInput = {
  apiKey: string
  baseUrl?: string
  chatBaseUrl?: string
  chatModel?: string
}

const emptyView = (provider: ProviderName): ProviderCredentialView => ({
  provider,
  configured: false,
  apiKeyHint: "",
  apiKeyMasked: "",
  baseUrl: "",
  chatBaseUrl: "",
  chatModel: "",
  updatedAt: null,
})

/// 列出该组织所有供应商的配置状态(没配的也给一条空壳,页面好渲染)
export async function listProviderCredentials(
  organizationId: string,
): Promise<ProviderCredentialView[]> {
  const rows = await prisma.providerCredential.findMany({
    where: { organizationId },
    select: {
      provider: true,
      apiKeyHint: true,
      baseUrl: true,
      chatBaseUrl: true,
      chatModel: true,
      updatedAt: true,
    },
  })
  return PROVIDERS.map((provider) => {
    const row = rows.find((r) => r.provider === provider)
    if (!row) return emptyView(provider)
    return {
      provider,
      configured: true,
      apiKeyHint: row.apiKeyHint,
      apiKeyMasked: maskKey(row.apiKeyHint),
      baseUrl: row.baseUrl ?? "",
      chatBaseUrl: row.chatBaseUrl ?? "",
      chatModel: row.chatModel ?? "",
      updatedAt: row.updatedAt.toISOString(),
    }
  })
}

/// 保存/覆盖凭证。返回给页面的视图(掩码)
export async function saveProviderCredential(
  organizationId: string,
  provider: ProviderName,
  userId: string,
  input: ProviderCredentialInput,
): Promise<ProviderCredentialView> {
  const apiKey = input.apiKey.trim()
  if (!apiKey) throw new Error("API Key 不能为空")

  const data = {
    apiKeyCipher: encryptSecret(apiKey),
    apiKeyHint: secretHint(apiKey),
    // 空串按"没填"处理 → 存 null,取用时回落供应商默认值
    baseUrl: input.baseUrl?.trim() || null,
    chatBaseUrl: input.chatBaseUrl?.trim() || null,
    chatModel: input.chatModel?.trim() || null,
    updatedById: userId,
  }
  const row = await prisma.providerCredential.upsert({
    where: { organizationId_provider: { organizationId, provider } },
    create: { organizationId, provider, ...data },
    update: data,
    select: {
      apiKeyHint: true,
      baseUrl: true,
      chatBaseUrl: true,
      chatModel: true,
      updatedAt: true,
    },
  })
  return {
    provider,
    configured: true,
    apiKeyHint: row.apiKeyHint,
    apiKeyMasked: maskKey(row.apiKeyHint),
    baseUrl: row.baseUrl ?? "",
    chatBaseUrl: row.chatBaseUrl ?? "",
    chatModel: row.chatModel ?? "",
    updatedAt: row.updatedAt.toISOString(),
  }
}

/// 只改可选项(基址 / 默认模型),保留已存的密钥。对应页面上「留空则保持现有密钥不变」
export async function updateProviderOptions(
  organizationId: string,
  provider: ProviderName,
  userId: string,
  input: Omit<ProviderCredentialInput, "apiKey">,
): Promise<ProviderCredentialView | null> {
  const existing = await prisma.providerCredential.findUnique({
    where: { organizationId_provider: { organizationId, provider } },
    select: { id: true },
  })
  if (!existing) return null // 没有旧密钥可留,调用方要求用户填 key

  const row = await prisma.providerCredential.update({
    where: { id: existing.id },
    data: {
      baseUrl: input.baseUrl?.trim() || null,
      chatBaseUrl: input.chatBaseUrl?.trim() || null,
      chatModel: input.chatModel?.trim() || null,
      updatedById: userId,
    },
    select: {
      apiKeyHint: true,
      baseUrl: true,
      chatBaseUrl: true,
      chatModel: true,
      updatedAt: true,
    },
  })
  return {
    provider,
    configured: true,
    apiKeyHint: row.apiKeyHint,
    apiKeyMasked: maskKey(row.apiKeyHint),
    baseUrl: row.baseUrl ?? "",
    chatBaseUrl: row.chatBaseUrl ?? "",
    chatModel: row.chatModel ?? "",
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function deleteProviderCredential(
  organizationId: string,
  provider: ProviderName,
): Promise<void> {
  await prisma.providerCredential.deleteMany({ where: { organizationId, provider } })
}

/**
 * 取出可直接调用 AI 的明文凭证。没配返回 null —— 调用方据此回 400 并引导去设置页。
 * 只在服务端、真要发请求前调用;拿到的明文不要落日志、不要进响应体。
 */
export async function resolveAiCredentials(
  organizationId: string,
  provider: ProviderName = "evolink",
): Promise<AiCredentials | null> {
  const row = await prisma.providerCredential.findUnique({
    where: { organizationId_provider: { organizationId, provider } },
    select: { apiKeyCipher: true, baseUrl: true, chatBaseUrl: true, chatModel: true },
  })
  if (!row) return null
  return {
    apiKey: decryptSecret(row.apiKeyCipher),
    ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
    ...(row.chatBaseUrl ? { chatBaseUrl: row.chatBaseUrl } : {}),
    ...(row.chatModel ? { chatModel: row.chatModel } : {}),
  }
}
