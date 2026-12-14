// 一次请求编排多步工具调用，媒体任务只返回受理信息。
import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import type { ModelMessage } from "ai"

const Turn = Annotation.Root({
  messages: Annotation<ModelMessage[]>(),
  steps: Annotation<number>(),
  again: Annotation<boolean>(),
})

type Step = (messages: ModelMessage[], first: boolean) => Promise<{ replies: ModelMessage[]; again: boolean }>

// 工具执行由 AI SDK 完成，主图根据结果决定继续推理还是结束本轮。
export async function runAgent(messages: ModelMessage[], step: Step) {
  const graph = new StateGraph(Turn)
    .addNode("agent", async state => {
      const result = await step(state.messages, state.steps === 0)
      return { messages: [...state.messages, ...result.replies], steps: state.steps + 1, again: result.again }
    })
    .addEdge(START, "agent")
    .addConditionalEdges("agent", state => state.again && state.steps < 6 ? "agent" : END)
    .compile()
  await graph.invoke({ messages, steps: 0, again: false })
}
