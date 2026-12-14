// 回查任务后继续推理，普通回复直接结束。
import { expect, it } from "vitest"
import { runAgent } from "./agent"

it("工具结果回流且本轮只启动一次", async () => {
  const rounds: boolean[] = []
  await runAgent([], async (messages, first) => {
    rounds.push(first)
    if (!first) expect(messages[0].content).toBe("图片已生成")
    return { replies: [{ role: "assistant", content: "图片已生成" }], again: first }
  })
  expect(rounds).toEqual([true, false])
})

it("重复工具调用有步数上限", async () => {
  let count = 0
  await runAgent([], async () => {
    count++
    return { replies: [], again: true }
  })
  expect(count).toBe(6)
})
