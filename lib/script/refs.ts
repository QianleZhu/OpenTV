// 资产参考图锚定:把提示词里的「@资产名」映射到 Seedance 的「@图片N」位置引用。
// 设计期提示词用语义名(稳定,重排/换图不破);生成期在这里确定性重写(纯字符串,无 LLM):
//   1) 收集提示词里引用到的、且已有图的资产,按首次出现位置排序 → 图片1..N
//   2) 生成「资产图锚定」块(角色 X 的参考图是 @图片N)
//   3) 把正文里的 @资产名 全部替换为 @图片N

import type { ScriptAsset } from "./types"

const KIND_LABEL: Record<string, string> = { character: "角色", scene: "场景", prop: "道具" }

export type AssetRef = { asset: ScriptAsset; slot: number } // slot 从 1 起 = 图片N

/// 从提示词里找出**用 @ 显式引用**到的、有图的资产,按首次出现位置排 图片1..N。
///
/// 必须带 @:只匹配裸名字会出两种毛病——
///   ① 白占参考图额度:提示词里顺口写了「模特主体=…」就把模特图挂上去,还生成一行
///      「角色 模特 的参考图是 @图片1」,而正文里根本没有 @图片1。Seedance 图片上限 9 张,
///      这种白占很容易把真正要用的参考图挤掉。
///   ② 名字是常用词(模特 / 场景 / 分镜图)时,几乎每次生成都会莫名其妙带图。
/// 合成阶段产出的提示词本来就是「资产用 @规范名 逐字引用」(见 lib/script/prompts.ts),
/// 所以要求 @ 才是与上游一致的语义。
export function collectAssetRefs(prompt: string, assets: ScriptAsset[]): AssetRef[] {
  // 长名优先占位匹配：防止「@咖啡馆二楼」把前缀「@咖啡馆」也误收进参考图，白占槽位。
  // 等长替换成 \0 以保留原始字符下标，排序仍严格按首次出现位置。
  let masked = prompt
  const matches: { asset: ScriptAsset; pos: number }[] = []
  const candidates = assets
    .filter((a) => a.imageUrl && a.name)
    .sort((a, b) => b.name.length - a.name.length)
  for (const asset of candidates) {
    const token = `@${asset.name}`
    const pos = masked.indexOf(token)
    if (pos < 0) continue
    matches.push({ asset, pos })
    masked = masked.split(token).join("\0".repeat(token.length))
  }
  return matches
    .sort((x, y) => x.pos - y.pos)
    .map((x, i) => ({ asset: x.asset, slot: i + 1 }))
}

/// 参考图引用 token,按模型解析语法。**各家不一样,写错就等于没引用**:
///   Seedance(2.0 / 2.5)= @imageN —— 按官方文档。曾经用的是中文 @图片N(来自仓库自带的
///                 seedance2-skill 实践资料),2026-08-07 按文档统一改成英文形式。
///                 手写的 @图片N 现在会被 handwrittenRefTokens 检出来提示。
///   Kling(kling-o3-image-to-video)= <<<image_N>>>
///             注意别照搬 reference-to-video 变体的 <<<element_N>>> —— 那是另一个端点
///   Wan 3.0 / MiniMax H3 = Image N —— 它**没有**锚定语法,官方文档明确说不支持 @image1 这类写法,
///                靠的是正文里按数组顺序称呼「Image 1」「Image 2」(位置命名)
export function refToken(slot: number, model?: string): string {
  if (model?.startsWith("kling")) return `<<<image_${slot}>>>`
  if (model?.startsWith("minimax") || model?.startsWith("wan")) return `Image ${slot}`
  return `@image${slot}`
}

/// 「资产图锚定」块 + 重写后的提示词(@资产名 → 按模型语法的引用 token)
export function anchorPrompt(prompt: string, refs: AssetRef[], model?: string): string {
  if (refs.length === 0) return prompt
  const anchor = refs
    .map((r) => `${KIND_LABEL[r.asset.kind] ?? "资产"} ${r.asset.name} 的参考图是 ${refToken(r.slot, model)}`)
    .join("\n")
  let body = prompt
  // 长名优先替换:资产名互为前缀时(如「模特」与「模特二」),先换短的会把长的截断——
  // 「@模特二」被换成「@图片1二」,引用当场报废。按名长降序,长的先被吃掉就不会误伤。
  for (const r of [...refs].sort((a, b) => b.asset.name.length - a.asset.name.length)) {
    body = body.split(`@${r.asset.name}`).join(refToken(r.slot, model))
  }
  return `资产图锚定:\n${anchor}\n\n${body}`
}

export function refUrls(refs: AssetRef[]): string[] {
  return refs.map((r) => r.asset.imageUrl!) // collectAssetRefs 已过滤有图
}

/// 音频锚定:接了音频节点时,在提示词前面点明这几段音频是干什么用的。
/// 光把 audio_urls 传过去,模型不一定知道该拿它当 BGM 还是当音效参考——Seedance 的
/// 官方用法是提示词里显式写「背景BGM参考 @audio1」(与 @imageN 同族)。
///
/// Seedance 和 Wan 都支持音频参考，提示词里的编号按素材数组顺序生成。
export function audioAnchor(count: number, model?: string): string {
  if (count <= 0 || (model && !model.startsWith("seedance") && !model.startsWith("wan"))) return ""
  // Wan 以自然语言编号引用音频，Seedance 用专用 token。
  const tokens = Array.from({ length: count }, (_, i) => model?.startsWith("wan") ? `Audio ${i + 1}` : `@audio${i + 1}`).join("、")
  return `背景BGM参考 ${tokens}(保持其节奏与情绪,不要另配音乐)`
}

/// 把音频锚定并进提示词(放在最前,与「资产图锚定」同一位置逻辑)
export function withAudioAnchor(prompt: string, count: number, model?: string): string {
  const anchor = audioAnchor(count, model)
  return anchor ? `${anchor}\n\n${prompt}` : prompt
}

/// 提示词里有没有**手写的模型侧 token**(@imageN / @图片N / <<<image_N>>> …)。
///
/// 这是个静默故障:那些 token 是 anchorPrompt 从 @资产名 转出来的**产物**,
/// 不是输入。人(或 Agent)自己写 @image1 的话,collectAssetRefs 找的是 @资产名 ——
/// 一个引用都匹配不到 → 参考图不会下发 → 模型看不到任何参考图,
/// 而手写的编号也和实际下发顺序毫无关系。报错才能让人发现,不然只会觉得「模型不听话」。
export function handwrittenRefTokens(prompt: string): string[] {
  const found = new Set<string>()
  // 英文形式(现在的正式语法)和历史的中文形式都要抓 —— 两种手写都会让引用失效
  for (const m of prompt.matchAll(/@(?:image|video|audio)\s*\d+/gi)) found.add(m[0])
  for (const m of prompt.matchAll(/@(?:图片|视频|音频)\s*\d+/g)) found.add(m[0])
  for (const m of prompt.matchAll(/<<<\s*(?:image|element|video)_\d+\s*>>>/gi)) found.add(m[0])
  return [...found]
}
