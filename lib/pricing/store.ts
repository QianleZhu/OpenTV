// 价目表解析(server-only):PricingOverride 覆盖优先,代码默认值兜底。
// 和 lib/prompts/store.ts 同一套路子——每次查库、不做缓存,换「管理页改完立即生效」。
// 表最多几十行,一次 findMany 的开销相对模型调用可以忽略。
import "server-only"

import { prisma } from "@/lib/db"
import { applyOverrides, defaultResolvedPricing, type ResolvedPricing } from "./quote"
import { CONFIG_KEYS, PRICING_REGISTRY, modelPriceKey, priceFields } from "./registry"

/// 线上真正生效的价目表。**扣费和报价都必须走它**,别直接用 defaultResolvedPricing()
export async function resolvePricing(): Promise<ResolvedPricing> {
  const rows = await prisma.pricingOverride.findMany()
  if (rows.length === 0) return defaultResolvedPricing()
  const overrides: Record<string, number> = {}
  for (const row of rows) overrides[row.key] = row.value
  return applyOverrides(defaultResolvedPricing(), overrides)
}

/// 管理页的数据:注册表全部条目 + 各自的覆盖状态 + 当前生效值
export async function listPricingStatuses() {
  const rows = await prisma.pricingOverride.findMany()
  const byKey = new Map(rows.map((r) => [r.key, r]))

  const models = PRICING_REGISTRY.map((entry) => ({
    modelId: entry.modelId,
    kind: entry.pricing.kind,
    verified: entry.verified,
    note: entry.note ?? null,
    fields: priceFields(entry.pricing).map((f) => {
      const key = modelPriceKey(entry.modelId, f.field)
      const override = byKey.get(key)
      return {
        key,
        label: f.label,
        /// 代码默认值(「恢复默认」要恢复到这个)
        defaultValue: f.value,
        /// 当前生效值
        value: override?.value ?? f.value,
        overridden: override !== undefined,
        updatedAt: override?.updatedAt.toISOString() ?? null,
      }
    }),
  }))

  const globals = [
    { key: CONFIG_KEYS.signupCredits, label: "新用户赠送积分" },
    { key: CONFIG_KEYS.usdToCny, label: "美元 → 人民币汇率" },
    { key: CONFIG_KEYS.markupVideo, label: "视频倍率" },
    { key: CONFIG_KEYS.markupImage, label: "图片倍率" },
    { key: CONFIG_KEYS.markupText, label: "文本倍率(0 = 不计费)" },
  ].map((g) => {
    const override = byKey.get(g.key)
    const defaults = defaultResolvedPricing()
    const defaultValue =
      g.key === CONFIG_KEYS.signupCredits
        ? defaults.signupCredits
        : g.key === CONFIG_KEYS.usdToCny
          ? defaults.usdToCny
          : defaults.markup[g.key.slice("markup.".length) as "video" | "image" | "text"]
    return {
      ...g,
      defaultValue,
      value: override?.value ?? defaultValue,
      overridden: override !== undefined,
      updatedAt: override?.updatedAt.toISOString() ?? null,
    }
  })

  return { globals, models }
}

/// 改一个价。value 传 null = 删除覆盖 = 恢复代码默认值
export async function setPriceOverride(key: string, value: number | null, updatedById?: string) {
  if (value === null) {
    await prisma.pricingOverride.deleteMany({ where: { key } })
    return
  }
  if (!Number.isFinite(value) || value < 0) throw new Error("价格必须是非负数")
  await prisma.pricingOverride.upsert({
    where: { key },
    create: { key, value, updatedById },
    update: { value, updatedById },
  })
}
