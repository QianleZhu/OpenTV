// 用量聚合(server-only):按天、按模型把积分流水汇总成图表要的形状。
//
// ## 这个文件为什么能存在
// 2026-08-06 那次把「用量总览 / 按模型」两个 tab 下掉了,理由是**永远兑现不了**:
// 供应商的额度接口只给「已用 / 剩余」两个总数,拿不到分模型明细,那张堆叠柱状图
// 没有任何真实数据源。留着就是持续误导。
// 现在积分是**我们自己记的账** —— 每一笔都带 modelId、时间和计价快照,
// 那个前提不成立了,所以把页面拿回来。
//
// ## 为什么走原生 SQL
// 「按天分组」Prisma 的 groupBy 表达不了(它只能按整列分组,不能 date_trunc)。
// 两句 SQL 比拉全量流水回来在内存里 reduce 干净得多 —— 重度用户的流水会有几千条。
//
// ⚠️ 按 **本地时区** 分天:用户看到的「今天花了多少」得和他的今天一致,
// 按 UTC 分会让晚上 8 点之后的消费掉到第二天。
//
// ⚠️ 时区要**写两次**:`AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}`。
// createdAt 在库里是 `timestamp without time zone`(Prisma 存的是 UTC 数值)。
// 只写一次 `AT TIME ZONE 'Asia/Shanghai'` 是**把那个 UTC 数值当成上海时间去解释**,
// 方向正好是反的 —— 整天偏 8 小时,今天的消费会掉到昨天那根柱子上。
// 第一次 AT TIME ZONE 'UTC' 是「声明它本来是 UTC」,第二次才是「转成本地」。
// 集成测试里那条「今天应该有 3224」就是为了钉住这件事(它真的抓到过)。

import "server-only"

import { prisma } from "@/lib/db"
import { modelLabel } from "@/lib/ai/model-registry"

/// 图表配色。**按模型 id 稳定取色**,不按数组下标 ——
/// 下标会随「这段时间用过哪些模型」漂移,同一个模型今天蓝色明天绿色,看着像换了个模型。
const PALETTE = [
  "#2563eb", "#7c3aed", "#059669", "#d97706", "#dc2626",
  "#0891b2", "#c026d3", "#65a30d", "#e11d48", "#4f46e5",
]

export function modelColor(modelId: string): string {
  let h = 0
  for (let i = 0; i < modelId.length; i++) h = (h * 31 + modelId.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export type UsageSummary = {
  /// 区间内消耗的积分(正数)
  spent: number
  /// 区间内发放的积分(正数)
  granted: number
  /// 区间内退回的积分(正数)
  refunded: number
  /// 按模型汇总,消耗多的在前
  byModel: { modelId: string; label: string; color: string; credits: number }[]
  /// 每天一行,键是模型 id:{ date: "08-01", "seedance-ref": 3224, ... }
  daily: Record<string, string | number>[]
  /// 图例(只含区间内真的用过的模型)
  models: { key: string; name: string; color: string }[]
}

const TZ = process.env.APP_TIMEZONE || "Asia/Shanghai"

export async function getUsageSummary(userId: string, days = 30): Promise<UsageSummary> {
  const since = new Date(Date.now() - days * 86_400_000)

  // 一句 SQL 拿「天 × 模型」的**净**消耗。
  //
  // ⚠️ 退回要**抵消掉**,不能只统计 spend:生成失败退回之后,那笔实际花了 0,
  // 把它算成消耗会让「这个模型花了我多少钱」这个问题的答案是错的。
  // 退回行的 delta 是正的,所以 SUM(-delta) 天然把它减掉。
  // HAVING <> 0 把净额为 0 的模型剔掉 —— 全额退回的模型不该出现在图例里。
  //
  // 边角情况:扣费和退回**跨天**时(轮询超时可能拖到第二天),第二天那根柱子会是负的。
  // 这是如实反映,不做粉饰;真实里退回基本和扣费同天落地。
  const rows = await prisma.$queryRaw<{ day: string; modelId: string | null; credits: bigint }[]>`
    SELECT to_char(("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}), 'MM-DD') AS day,
           "modelId",
           SUM(-"delta")::bigint AS credits
    FROM credit_ledger
    WHERE "userId" = ${userId}
      AND "createdAt" >= ${since}
      AND kind IN ('spend', 'refund')
    GROUP BY 1, 2
    HAVING SUM(-"delta") <> 0
    ORDER BY 1 ASC
  `

  const totals = await prisma.$queryRaw<{ kind: string; credits: bigint }[]>`
    SELECT kind, SUM(ABS("delta"))::bigint AS credits
    FROM credit_ledger
    WHERE "userId" = ${userId} AND "createdAt" >= ${since}
    GROUP BY 1
  `

  const totalOf = (kind: string) => Number(totals.find((t) => t.kind === kind)?.credits ?? 0)
  // 消耗一律用**净额**,和 byModel / daily 同口径 —— 三处对不上的话用户会以为哪里算错了
  const refunded = totalOf("refund")
  const spent = totalOf("spend") - refunded

  // 按模型汇总
  const perModel = new Map<string, number>()
  for (const r of rows) {
    const id = r.modelId ?? "(未记录模型)"
    perModel.set(id, (perModel.get(id) ?? 0) + Number(r.credits))
  }
  const byModel = [...perModel.entries()]
    .map(([modelId, credits]) => ({
      modelId,
      label: modelLabel(modelId),
      color: modelColor(modelId),
      credits,
    }))
    .sort((a, b) => b.credits - a.credits)

  // 按天铺成图表要的宽表。**没有消费的日子也要有一行**,否则 x 轴会把空档压缩掉,
  // 看上去像天天都在花钱
  const byDay = new Map<string, Record<string, string | number>>()
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000)
    const key = d.toLocaleDateString("en-CA", { timeZone: TZ }).slice(5) // MM-DD
    byDay.set(key, { date: key })
  }
  for (const r of rows) {
    const row = byDay.get(r.day)
    if (!row) continue // 落在窗口外的(时区边界)直接跳过
    const id = r.modelId ?? "(未记录模型)"
    row[id] = (Number(row[id]) || 0) + Number(r.credits)
  }

  return {
    spent,
    granted: totalOf("grant"),
    refunded,
    byModel,
    daily: [...byDay.values()],
    models: byModel.map((m) => ({ key: m.modelId, name: m.label, color: m.color })),
  }
}
