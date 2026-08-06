// 系统提示词解析(server-only):PromptOverride 覆盖优先,代码默认值兜底。
//
// 每次调用都查库(单键 findUnique / 批量 findMany):一次管线跑十来次查询,
// 相对模型调用的秒级耗时可以忽略 —— 换来「管理页改完立即生效」,不做缓存不做失效。
import "server-only"

import { prisma } from "@/lib/db"
import {
  PROMPT_REGISTRY,
  promptEntry,
  renderPromptTemplate,
  styleFieldKey,
  STYLE_TEXT_FIELDS,
} from "./registry"
import { STYLE_PACK_SPECS, type StylePackSpec } from "@/lib/video-dsl/style-packs"
import type { StylePack } from "@/lib/video-dsl/schema"

/// 取一条提示词正文(覆盖 ?? 默认),不插值。
export async function getPromptBody(key: string): Promise<string> {
  const entry = promptEntry(key)
  if (!entry) throw new Error(`未注册的提示词键:${key}(清单在 lib/prompts/registry.ts)`)
  const override = await prisma.promptOverride.findUnique({ where: { key } })
  return override?.body ?? entry.defaultBody
}

/// 取一条并插值 —— 调用点的主入口。
export async function getPrompt(key: string, vars?: Record<string, string>): Promise<string> {
  return renderPromptTemplate(await getPromptBody(key), vars)
}

/// 风格包(生成侧)带覆盖解析:文字字段(tone/imageDirection/characterSheetDirection)
/// 可被管理页覆盖,结构字段(label/imageModel/hint)始终来自代码。
/// 管线节点用这个,别再直接用 stylePackSpec() —— 那个是纯代码默认(客户端 UI 用它没问题)。
export async function resolveStylePackSpec(style: StylePack): Promise<StylePackSpec> {
  const base = STYLE_PACK_SPECS[style] ?? STYLE_PACK_SPECS.webtoon
  const keys = STYLE_TEXT_FIELDS.map((f) => styleFieldKey(style, f))
  const overrides = await prisma.promptOverride.findMany({ where: { key: { in: keys } } })
  if (overrides.length === 0) return base

  const byKey = new Map(overrides.map((o) => [o.key, o.body]))
  const spec = { ...base }
  for (const field of STYLE_TEXT_FIELDS) {
    const body = byKey.get(styleFieldKey(style, field))
    if (body !== undefined) spec[field] = body
  }
  return spec
}

/// 管理页的数据:全部注册项 + 各自的覆盖状态。
export async function listPromptStatuses() {
  const overrides = await prisma.promptOverride.findMany()
  const byKey = new Map(overrides.map((o) => [o.key, o]))
  return PROMPT_REGISTRY.map((entry) => {
    const o = byKey.get(entry.key)
    return {
      ...entry,
      override: o ? { body: o.body, updatedAt: o.updatedAt.toISOString() } : null,
    }
  })
}

export async function savePromptOverride(key: string, body: string, updatedById?: string) {
  if (!promptEntry(key)) throw new Error(`未注册的提示词键:${key}`)
  await prisma.promptOverride.upsert({
    where: { key },
    update: { body, updatedById },
    create: { key, body, updatedById },
  })
}

export async function resetPromptOverride(key: string) {
  await prisma.promptOverride.deleteMany({ where: { key } })
}
