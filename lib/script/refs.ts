// 资产参考图锚定:把提示词里的「@资产名」映射到 Seedance 的「@图片N」位置引用。
// 设计期提示词用语义名(稳定,重排/换图不破);生成期在这里确定性重写(纯字符串,无 LLM):
//   1) 收集提示词里引用到的、且已有图的资产,按首次出现位置排序 → 图片1..N
//   2) 生成「资产图锚定」块(角色 X 的参考图是 @图片N)
//   3) 把正文里的 @资产名 全部替换为 @图片N

import type { ScriptAsset } from "./types"

const KIND_LABEL: Record<string, string> = { character: "角色", scene: "场景", prop: "道具" }

export type AssetRef = { asset: ScriptAsset; slot: number } // slot 从 1 起 = 图片N

/// 从提示词里找出引用到的、有图的资产,按首次出现位置排 图片1..N
export function collectAssetRefs(prompt: string, assets: ScriptAsset[]): AssetRef[] {
  return assets
    .filter((a) => a.imageUrl && a.name && prompt.includes(a.name))
    .map((a) => ({ asset: a, pos: prompt.indexOf(a.name) }))
    .sort((x, y) => x.pos - y.pos)
    .map((x, i) => ({ asset: x.asset, slot: i + 1 }))
}

/// 参考图引用 token,按模型解析语法:Seedance = @图片N;Kling = <<<image_N>>>
export function refToken(slot: number, model?: string): string {
  return model?.startsWith("kling") ? `<<<image_${slot}>>>` : `@图片${slot}`
}

/// 「资产图锚定」块 + 重写后的提示词(@资产名 → 按模型语法的引用 token)
export function anchorPrompt(prompt: string, refs: AssetRef[], model?: string): string {
  if (refs.length === 0) return prompt
  const anchor = refs
    .map((r) => `${KIND_LABEL[r.asset.kind] ?? "资产"} ${r.asset.name} 的参考图是 ${refToken(r.slot, model)}`)
    .join("\n")
  let body = prompt
  for (const r of refs) {
    body = body.split(`@${r.asset.name}`).join(refToken(r.slot, model))
  }
  return `资产图锚定:\n${anchor}\n\n${body}`
}

export function refUrls(refs: AssetRef[]): string[] {
  return refs.map((r) => r.asset.imageUrl!) // collectAssetRefs 已过滤有图
}
