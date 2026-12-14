// 每次制作使用独立检查点，人工确认时释放执行进程。
import { Annotation, Command, END, interrupt, START, StateGraph } from "@langchain/langgraph"
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres"
import type { WorkflowTask } from "@prisma/client"
import { prisma } from "@/lib/db"
import { nextPhase, runStoryPhase, type PhaseId } from "../graph"
import { getEpisode, getOrCreateShow, updateShow } from "../store"
import { tasks } from "./queue"

const State = Annotation.Root({
  phase: Annotation<PhaseId>(),
  feedback: Annotation<string>(),
})
let saver: Promise<PostgresSaver> | undefined

// 仅生产进程初始化检查点表。
async function openSaver() {
  const store = PostgresSaver.fromConnString(process.env.DATABASE_URL!)
  await store.setup()
  return store
}

// 重新加载本阶段输入，避免确认期间的编辑被旧检查点覆盖。
async function executePhase(task: WorkflowTask, phase: PhaseId, feedback: string) {
  const { projectId, episodeId, id } = task
  const input = task.input as { topic: string; extra?: string; targetSeconds: number }
  const episode = await getEpisode(projectId, episodeId)
  if (!episode || (phase !== "script" && !episode.doc.scenes.length)) throw new Error("请先生成剧本")
  const show = await getOrCreateShow(projectId)
  const where = { id, status: "running" }
  await tasks.update({ where, data: { progress: { phase } } })
  const warnings: string[] = []
  const output = await runStoryPhase({
    ...input, projectId, phase, style: show.style, aspect: show.aspect, chatModel: show.chatModel,
    narrationVoice: show.narrationVoice, existingCharacters: show.characters, initialScenes: episode.doc.scenes,
    characterFeedback: feedback,
    onEvent(event) {
      if (event.type === "warn") warnings.push(event.message)
    },
  })
  // 产物和任务进度同事务提交，取消或版本冲突时不写旧结果。
  await prisma.$transaction(async db => {
    await db.workflowTask.update({ where, data: { progress: { phase, next: nextPhase(phase), warnings } } })
    const doc = { ...episode.doc, scenes: output.scenes }
    const saved = await db.episode.updateMany({
      where: { id: episodeId, projectId, updatedAt: new Date(episode.updatedAt) },
      data: { doc, docVersion: doc.version },
    })
    if (!saved.count) throw new Error("初稿已修改，请按最新内容重新制作")
    if (phase === "characters") await updateShow(projectId, { characters: output.characters }, db)
  })
  if (warnings.length) throw new Error(warnings.join("；"))
}

// 确认节点不含付费操作，恢复时只重新读取用户决定。
export async function produce(task: WorkflowTask) {
  const checkpointer = await (saver ??= openSaver())
  const input = task.input as { phase: PhaseId; feedback?: string; mode?: string }
  const config = { configurable: { thread_id: "production-" + task.id } }
  const graph = new StateGraph(State)
    .addNode("execute", async state => {
      await executePhase(task, state.phase, state.feedback)
      return { feedback: "" }
    })
    .addNode("advance", state => {
      const next = nextPhase(state.phase)!
      if (input.mode === "auto") return { phase: next }
      const decision = interrupt({ next }) as { feedback?: string }
      return { phase: decision.feedback ? "characters" as const : next, feedback: decision.feedback ?? "" }
    })
    .addEdge(START, "execute")
    .addConditionalEdges("execute", state => nextPhase(state.phase) ? "advance" : END)
    .addEdge("advance", "execute")
    .compile({ checkpointer })
  const previous = await graph.getState(config)
  const start: Parameters<typeof graph.invoke>[0] = previous.next?.includes("advance")
    ? new Command({ resume: { feedback: input.feedback } })
    : previous.next?.length ? null : { phase: input.phase, feedback: input.feedback ?? "" }
  await graph.invoke(start, config)
  const snapshot = await graph.getState(config)
  if (snapshot.next.length) {
    await tasks.update({ where: { id: task.id, status: "running" }, data: { status: "waiting" } })
  }
  const episode = await getEpisode(task.projectId, task.episodeId)
  return { episodeId: task.episodeId, version: episode!.updatedAt, phase: snapshot.values.phase as string }
}
