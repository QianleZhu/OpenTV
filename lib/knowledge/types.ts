import type { KnowledgeCategory } from "./categories"

/// 一篇内置资料。**正文里不要用三个反引号的代码块** —— 这些常量是模板字符串,
/// 反引号要转义,而转义过的 Markdown 极易在下次编辑时被改坏(踩过两次)。
/// 要展示示例就用缩进块或「」引号,资料是手艺散文不是代码,读起来反而更顺。
export type BuiltinDoc = {
  /// 幂等种入的键,**定了就别改** —— 改了等于新开一篇。
  /// 和 slug 分开:slug 是 URL 标识,用户改标题时可能想跟着换;builtinKey 永远不变
  builtinKey: string
  /// URL 里用的标识,工作区内唯一
  slug: string
  title: string
  summary: string
  category: KnowledgeCategory
  tags: string[]
  /// 转述第三方材料时必须填(MIT 材料要求保留署名);全原创留空
  attribution?: string
  /// 列表排序,小的在前
  sortOrder: number
  body: string
}
