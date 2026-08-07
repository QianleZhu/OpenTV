// 内置资料的唯一清单。加一篇 = 在对应的 docs/*.ts 里加一条,这里自动收上来。
//
// slug 是幂等种入的键,**定了就别改** —— 改 slug 等于新开一篇,旧的那篇会留在库里
// 变成孤儿(改标题、改正文都没问题,那才是升级)。

import type { BuiltinDoc } from "./types"
import { structureDocs } from "./docs/structure"
import { cameraDocs } from "./docs/camera"
import { lightDocs } from "./docs/light"
import { craftDocs } from "./docs/craft"
import { productionDocs } from "./docs/production"

export const BUILTIN_DOCS: BuiltinDoc[] = [
  ...structureDocs,
  ...cameraDocs,
  ...lightDocs,
  ...craftDocs,
  ...productionDocs,
]

/// slug 撞车会让 upsert 互相覆盖,而且症状是「改了 A 结果 B 变了」,极难查。
/// 单测盯着这条。
export function duplicateSlugs(): string[] {
  const seen = new Set<string>()
  const dupes = new Set<string>()
  for (const d of BUILTIN_DOCS) {
    if (seen.has(d.slug)) dupes.add(d.slug)
    seen.add(d.slug)
  }
  return [...dupes]
}
