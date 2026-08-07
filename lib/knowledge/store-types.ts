// 入参类型单独成文件:validation.ts 要用它,而 store.ts 是 server-only,
// 校验逻辑本身不该被拖进 server-only(它是纯函数,得能单测)。

export type KnowledgeDocInput = {
  title: string
  summary: string
  category: string
  tags: string[]
  body: string
}
