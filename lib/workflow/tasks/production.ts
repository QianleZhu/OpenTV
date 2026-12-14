import { isDeepStrictEqual } from "node:util"
import { EDIT_FPS } from "../edit-schema"
// 每次制作使用独立检查点，人工确认时释放执行进程。
import { Annotation, Command, END, interrupt, START, StateGraph } from "@langchain/langgraph"
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres"
import type { WorkflowTask } from "@prisma/client"
import type { CandidateInput } from "./candidate"
import { applyVoice } from "../voice-lines"
import { prisma } from "@/lib/db"
import { nextPhase, runStoryPhase, type PhaseId } from "../graph"
import { getEpisode, getOrCreateShow, updateShow } from "../store"
import { control, submit, wakeParent, tasks } from "./queue"

const State = Annotation.Root({
  phase: Annotation<PhaseId>(),
  children: Annotation<string[]>(),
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
  const plans: CandidateInput[] = []
  if (phase === "voice") {
    for (const scene of episode.doc.scenes) for (const line of scene.lines) {
      if (!line.audioUrl && line.text.trim()) plans.push({ clipId: line.id, audioTrack: "voice", prompt: line.text, voice: show.narrationVoice })
    }
  }
  const output = phase === "voice" ? { scenes: episode.doc.scenes, characters: show.characters } : await runStoryPhase({
    planImage: (clipId, image) => plans.push({ clipId, image, prompt: image.prompt }),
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
    if (phase === "characters") {
      // 节目共享的其他角色在本集未出场时仍要保留。
      const latest = await getOrCreateShow(projectId, db)
      const cast = new Map(latest.characters.map(character => [character.id, character]))
      for (const character of output.characters) cast.set(character.id, character)
      await updateShow(projectId, { characters: Array.from(cast.values()) }, db)
    }
  })
  if (warnings.length) throw new Error(warnings.join("；"))
  const children: string[] = []
  const scope = { projectId, episodeId, userId: task.userId }
  for (const plan of plans) {
    if (!await tasks.count({ where })) throw new Error("制作已取消")
    const source = phase === "render" ? output.scenes.find(scene => scene.id === plan.clipId) : undefined
    const character = phase === "characters" ? output.characters.find(item => item.id === plan.clipId) : undefined
    const job = await submit(scope, plan.image ? "image" : "audio", {
      ...plan, original: source ?? character,
    },
      [id, task.attempt, phase, plan.clipId].join("-"), plan.clipId, id)
    children.push(job.taskId)
  }
  return children
}

// 确认节点不含付费操作，恢复时只重新读取用户决定。
export async function produce(task: WorkflowTask) {
  const checkpointer = await (saver ??= openSaver())
  const input = task.input as { phase: PhaseId; feedback?: string; mode?: string }
  const config = { configurable: { thread_id: "production-" + task.id } }
  const graph = new StateGraph(State)
    .addNode("execute", async state => {
      const children = await executePhase(task, state.phase, state.feedback)
      return { feedback: "", children }
    })
    .addNode("collect", async state => {
      if (state.children.length) {
        interrupt({ children: state.children })
        await collect(task, state.phase, state.children)
      }
      return { children: [] as string[] }
    })
    .addNode("advance", state => {
      const next = nextPhase(state.phase)!
      if (input.mode === "auto") return { phase: next }
      const decision = interrupt({ next }) as { feedback?: string }
      return { phase: decision.feedback ? "characters" as const : next, feedback: decision.feedback ?? "" }
    })
    .addEdge(START, "execute")
    .addEdge("execute", "collect")
    .addConditionalEdges("collect", state => nextPhase(state.phase) ? "advance" : END)
    .addEdge("advance", "execute")
    .compile({ checkpointer })
  const previous = await graph.getState(config)
  // 部分失败时保留已生成的素材，只调度失败项。
  if (previous.next?.includes("collect")) {
    const children = previous.values.children as string[]
    const rows = await tasks.findMany({ where: { id: { in: children } } })
    // 失败时保持原来的中断点，重试后再完成正式恢复。
    if (rows.some(row => row.status === "failed") && !task.error) {
      await collect(task, previous.values.phase, children)
    }
    if (rows.some(row => row.status === "failed") && task.error) {
      for (const row of rows.filter(row => row.status === "failed")) {
        await control({ projectId: task.projectId, episodeId: task.episodeId, userId: task.userId }, row.id, "retry")
      }
      await waitForChildren(task, children, previous.values.phase)
      return { episodeId: task.episodeId }
    }
  }
  const start: Parameters<typeof graph.invoke>[0] = previous.next?.some(node => node === "advance" || node === "collect")
    ? new Command({ resume: { feedback: previous.next.includes("advance") ? input.feedback : "" } })
    : previous.next?.length ? null : { phase: input.phase, feedback: input.feedback ?? "" }
  await graph.invoke(start, config)
  const snapshot = await graph.getState(config)
  if (snapshot.next.includes("collect")) {
    await waitForChildren(task, snapshot.values.children, snapshot.values.phase)
  } else if (snapshot.next.length) {
    await tasks.update({ where: { id: task.id, status: "running" }, data: { status: "waiting", input: { ...input, feedback: "" } } })
  }
  const episode = await getEpisode(task.projectId, task.episodeId)
  return { episodeId: task.episodeId, version: episode!.updatedAt, phase: snapshot.values.phase as string }
}

// 最快的子任务可能在父任务挂起前完成，因此挂起后也要检查一次。
async function waitForChildren(task: WorkflowTask, children: string[], phase: PhaseId) {
  await tasks.update({ where: { id: task.id, status: "running" }, data: { status: "waiting", error: null, progress: { phase, children } } })
  await wakeParent(task.id)
}

// 依据稳定标识合并成功结果，保留其他片段和人工修改。
async function collect(task: WorkflowTask, phase: PhaseId, children: string[]) {
  const rows = await tasks.findMany({ where: { id: { in: children } } })
  const { projectId, episodeId } = task
  const episode = await getEpisode(projectId, episodeId)
  if (!episode) throw new Error("集不存在")
  const show = await getOrCreateShow(projectId)
  let scenes = episode.doc.scenes
  const failed: string[] = []
  const changed = new Set<string>()
  for (const row of rows) {
    const item = (row.result as { candidates?: { url: string; durationSec?: number; sourceFrames?: number }[] } | null)?.candidates?.[0]
    if (!item || !row.targetId) {
      failed.push(row.targetId ?? row.id)
      continue
    }
    if (phase === "characters") {
      const character = show.characters.find(c => c.id === row.targetId)
      if (character && isDeepStrictEqual(JSON.parse(JSON.stringify(character)), (row.input as { original: unknown }).original)) {
        character.sheetUrl = item.url
        changed.add(character.id)
      }
    } else if (phase === "render") {
      scenes = scenes.map(scene => scene.id === row.targetId && isDeepStrictEqual(JSON.parse(JSON.stringify(scene)), (row.input as { original: unknown }).original) ? { ...scene, imageUrl: item.url } : scene)
    } else {
      const scene = scenes.find(scene => scene.lines.some(line => line.id === row.targetId && line.text === (row.input as CandidateInput).prompt))
      if (scene) scenes = applyVoice(scenes, { sceneId: scene.id, lineId: row.targetId, audioUrl: item.url, durationSec: item.durationSec ?? item.sourceFrames! / EDIT_FPS })
    }
  }
  const affected = scenes.filter(scene => scene.characterIds.some(id => changed.has(id))).map(scene => scene.id)
  await prisma.$transaction(async db => {
    await db.workflowTask.update({ where: { id: task.id, status: "running" }, data: { progress: { phase, next: nextPhase(phase), failed, affected } } })
    if (phase === "characters") await updateShow(projectId, { characters: show.characters }, db)
    else await db.episode.update({ where: { id: episodeId, updatedAt: new Date(episode.updatedAt) }, data: { doc: { ...episode.doc, scenes } } })
  })
  if (failed.length) throw new Error("素材生成失败：" + failed.join("、"))
}
