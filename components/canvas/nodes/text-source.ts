// 「文本源」判定:下游把哪些节点的 data.content 当提示词/剧本读取。
//
// 单独一个文件而不是并进 registry.tsx:registry 引了各节点组件,节点组件再引回 registry
// 就是循环依赖(ESM 能靠函数提升侥幸跑通,但改动顺序一变就炸)。这里零依赖,谁都能引。
//
// 文本节点存的是 HTML(Tiptap),视频拆解节点存的是 Markdown;调用方一律先剥标签再用,
// 所以两者走同一条通路。新增产文本的节点 = 这里加一个类型。

export function isTextSource(nodeType?: string | null): boolean {
  return nodeType === "text" || nodeType === "videoScript"
}
