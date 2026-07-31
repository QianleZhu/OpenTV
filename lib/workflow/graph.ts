// 图文视频管线(LangGraph)。主题 → 分段文案 → 自评 → 修订↺ → 配图描述 → fan-out 生图。
//
// LangGraph 只做**编排**(状态 / 分支 / 反思回环);每次模型调用仍走 AI SDK + Evolink
// (getAgentModel),和创作侧 lib/script/storyboard.ts 同一条纪律。
//
// 为什么这条管线值得上 LangGraph 而不是写几个顺序 await:
//   ① 反思回环(自评→修订)是有条件的循环,用图表达最清楚;
//   ② 它注定要接 checkpointer / interrupt(长任务恢复、关键步骤等人),
//      现在用图,那天不用重写。
//
// 服务端专用。生图是长任务(每张十几秒),所以整条管线通过 onEvent 逐步回吐进度,
// 由路由转成 NDJSON —— 用户能看着视频「逐渐成片」,而不是干等几分钟。
import "server-only"

import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { Output, generateText, jsonSchema, type JSONSchema7 } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import { generateSceneImage } from "./image"
import { newSceneId, type Scene, type StylePack, type VideoDoc } from "@/lib/video-dsl/schema"
import { buildImagePrompt, stylePackSpec } from "@/lib/video-dsl/style-packs"
import {
  CRITIQUE_SYSTEM,
  IMAGE_SUBJECT_SYSTEM,
  OUTLINE_SYSTEM,
  REVISE_SYSTEM,
  critiqueUser,
  imageSubjectUser,
  outlineUser,
  reviseUser,
} from "./prompts"

/// 反思上限。1 次足够去掉空话和长标题,再多只是拖延迟(创作侧同一结论)。
const MAX_REVISIONS = 1

/// 生图并发。**必须小** —— 供应商有并发限制,而且一次性打十几个请求出错就是一大片。
const IMAGE_CONCURRENCY = 3

/* ── 管线对外抛出的进度事件 ── */

export type PipelineEvent =
  | { type: "stage"; stage: string; message: string }
  | { type: "scenes"; scenes: Scene[]; message: string }
  /// 单张图回填:让画面一张一张长出来
  | { type: "image"; sceneId: string; url: string }
  | { type: "warn"; message: string }
  | { type: "done"; scenes: Scene[] }

export type OnEvent = (event: PipelineEvent) => void

/* ── 模型结构化输出 ── */

interface RawScene {
  id?: string
  kind?: string
  title?: string
  body?: string
  narration?: string
  durationSec?: number
}

const SCENES_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "kind", "title", "body", "narration", "durationSec"],
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["cover", "image", "quote"] },
          title: { type: "string" },
          body: { type: "string" },
          narration: { type: "string" },
          durationSec: { type: "number", minimum: 1, maximum: 15 },
        },
      },
    },
  },
}

const CRITIQUE_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["needsRevision", "issues", "suggestions"],
  properties: {
    needsRevision: { type: "boolean" },
    issues: { type: "array", items: { type: "string" } },
    suggestions: { type: "string" },
  },
}

const SUBJECTS_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["subjects"],
  properties: {
    subjects: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "subject"],
        properties: { id: { type: "string" }, subject: { type: "string" } },
      },
    },
  },
}

interface Critique {
  needsRevision: boolean
  issues: string[]
  suggestions: string
}

async function llmObject<T>(system: string, prompt: string, schema: JSONSchema7): Promise<T> {
  // 不下发 temperature:推理型模型只接受默认值,显式传会 400(创作侧踩过)。
  const result = await generateText({
    model: getAgentModel(),
    system,
    prompt,
    output: Output.object({ schema: jsonSchema<T>(schema) }),
  })
  return result.output
}

/// 模型给的段落收敛成合法 Scene:补默认值、修正 kind、保证 id 稳定且唯一。
///
/// 为什么要保 id:人在右边的手改是挂在 id 上的。模型可能重复、可能给 "s-new-1"
/// 这种占位,必须在这里统一成唯一真 id,否则修订一轮就把对应关系搞乱。
function normalizeScenes(raw: RawScene[]): Scene[] {
  const used = new Set<string>()
  return raw.map((r, i) => {
    let id = typeof r.id === "string" ? r.id.trim() : ""
    if (!id || id.startsWith("s-new") || used.has(id)) id = newSceneId()
    used.add(id)
    const kind: Scene["kind"] =
      r.kind === "cover" || r.kind === "quote" ? r.kind : i === 0 ? "cover" : "image"
    return {
      id,
      kind,
      title: (r.title ?? "").trim(),
      body: (r.body ?? "").trim(),
      narration: r.narration?.trim() || undefined,
      durationSec: Math.min(15, Math.max(1, r.durationSec ?? 4)),
      transition: "fade" as const,
    }
  })
}

const scenesJson = (scenes: Scene[]) =>
  JSON.stringify(
    scenes.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.title,
      body: s.body,
      narration: s.narration,
      durationSec: s.durationSec,
    })),
    null,
    2,
  )

/* ── LangGraph 状态 ── */

const State = Annotation.Root({
  topic: Annotation<string>(),
  extra: Annotation<string | undefined>(),
  style: Annotation<StylePack>(),
  aspect: Annotation<VideoDoc["aspect"]>(),
  projectId: Annotation<string>(),
  onEvent: Annotation<OnEvent>(),

  scenes: Annotation<Scene[]>({ reducer: (_, n) => n, default: () => [] }),
  critique: Annotation<Critique | null>({ reducer: (_, n) => n, default: () => null }),
  revisions: Annotation<number>({ reducer: (_, n) => n, default: () => 0 }),
})

type PipelineState = typeof State.State

/* ── 节点 ── */

async function outline(state: PipelineState): Promise<Partial<PipelineState>> {
  state.onEvent({ type: "stage", stage: "outline", message: "正在写分段文案…" })
  const spec = stylePackSpec(state.style)
  const out = await llmObject<{ scenes: RawScene[] }>(
    OUTLINE_SYSTEM(spec),
    outlineUser(state.topic, state.extra),
    SCENES_SCHEMA,
  )
  const scenes = normalizeScenes(out.scenes ?? [])
  // 文案一出来就抛给前端:此刻已经能预览一支纯文字视频了,不用等图
  state.onEvent({ type: "scenes", scenes, message: `写好 ${scenes.length} 段` })
  return { scenes }
}

async function review(state: PipelineState): Promise<Partial<PipelineState>> {
  state.onEvent({ type: "stage", stage: "review", message: "正在自评…" })
  const critique = await llmObject<Critique>(
    CRITIQUE_SYSTEM,
    critiqueUser(scenesJson(state.scenes)),
    CRITIQUE_SCHEMA,
  )
  return { critique }
}

async function revise(state: PipelineState): Promise<Partial<PipelineState>> {
  const c = state.critique
  state.onEvent({ type: "stage", stage: "revise", message: "按自评意见修订…" })
  const critique = c
    ? `${c.suggestions}\n${(c.issues ?? []).map((x) => `- ${x}`).join("\n")}`
    : ""
  const spec = stylePackSpec(state.style)
  const out = await llmObject<{ scenes: RawScene[] }>(
    REVISE_SYSTEM(spec),
    reviseUser(scenesJson(state.scenes), critique),
    SCENES_SCHEMA,
  )
  const scenes = out.scenes?.length ? normalizeScenes(out.scenes) : state.scenes
  state.onEvent({ type: "scenes", scenes, message: "已按自评修订" })
  return { scenes, revisions: state.revisions + 1 }
}

function afterReview(state: PipelineState): "revise" | "images" {
  return state.critique?.needsRevision && state.revisions < MAX_REVISIONS ? "revise" : "images"
}

/// 配图描述 + 生图。生图是整条管线最慢的一步,所以逐张回吐。
async function images(state: PipelineState): Promise<Partial<PipelineState>> {
  const scenes = state.scenes
  if (scenes.length === 0) return {}

  state.onEvent({ type: "stage", stage: "imagePrompts", message: "正在构思配图…" })
  const out = await llmObject<{ subjects: { id: string; subject: string }[] }>(
    IMAGE_SUBJECT_SYSTEM,
    imageSubjectUser(scenesJson(scenes)),
    SUBJECTS_SCHEMA,
  )
  // 按 id 对齐;模型偶尔漏 id,退回按下标对齐
  const byId = new Map((out.subjects ?? []).map((s) => [s.id, s.subject]))
  const subjects = scenes.map((s, i) => byId.get(s.id) ?? out.subjects?.[i]?.subject ?? s.title)

  state.onEvent({
    type: "stage",
    stage: "images",
    message: `正在生成 ${scenes.length} 张配图(每张十几秒,会逐张出现)…`,
  })

  const urls = new Map<string, string>()

  // 小并发窗口串着跑:供应商有并发限制,而且一次打十几个请求,出错就是一大片。
  for (let i = 0; i < scenes.length; i += IMAGE_CONCURRENCY) {
    const batch = scenes.slice(i, i + IMAGE_CONCURRENCY)
    await Promise.all(
      batch.map(async (scene, j) => {
        const subject = subjects[i + j]
        try {
          const url = await generateSceneImage(state.projectId, {
            prompt: buildImagePrompt(state.style, subject),
            aspect: state.aspect,
          })
          urls.set(scene.id, url)
          // 一张一张回吐 —— 这是「逐渐成片」的关键
          state.onEvent({ type: "image", sceneId: scene.id, url })
        } catch (error) {
          // 单张失败不拖垮整条:该段留空,渲染器会退回纯文字画面。
          // 这也是 spec §3.5 说的「降级替代」在这条管线上的具体落地。
          const reason = error instanceof Error ? error.message : String(error)
          state.onEvent({
            type: "warn",
            message: `第 ${i + j + 1} 段配图失败(该段暂时无图):${reason}`,
          })
        }
      }),
    )
  }

  const withImages = scenes.map((s) => (urls.has(s.id) ? { ...s, imageUrl: urls.get(s.id) } : s))
  state.onEvent({ type: "done", scenes: withImages })
  return { scenes: withImages }
}

const graph = new StateGraph(State)
  .addNode("outline", outline)
  .addNode("review", review)
  .addNode("revise", revise)
  .addNode("images", images)
  .addEdge(START, "outline")
  .addEdge("outline", "review")
  .addConditionalEdges("review", afterReview, ["revise", "images"])
  .addEdge("revise", "review")
  .addEdge("images", END)
  .compile()

export interface RunPipelineInput {
  projectId: string
  topic: string
  extra?: string
  style: StylePack
  aspect: VideoDoc["aspect"]
  onEvent: OnEvent
}

/// 跑一条图文视频管线,返回最终段落。
/// 调用方必须已经在 withProjectAi 的凭证作用域里(所有模型/生图调用都靠它拿 key)。
export async function runTextVideoPipeline(input: RunPipelineInput): Promise<Scene[]> {
  const final = await graph.invoke({
    projectId: input.projectId,
    topic: input.topic,
    extra: input.extra,
    style: input.style,
    aspect: input.aspect,
    onEvent: input.onEvent,
  })
  return final.scenes
}
