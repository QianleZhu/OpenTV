// 阶段1(确认镜头)的生成:LangGraph 编排的多步「分镜工作流」。
//   提炼资产 → 生成分镜 → 校对 →(需要则)修订↺校对 → 结束
// LangGraph 只负责编排(状态/条件/反思循环);每个节点内部仍用仓库已验证的
// AI SDK + Evolink 路径(generateText + Output.object + jsonSchema)做模型调用,
// 各族(GPT/Claude/Gemini)的分派照旧由 getAgentModel 处理。
// 服务端专用(仅被 storyboard 路由引用)。反思上限 1 次,控制延迟。
// 后续要「生成中途停下等用户改」时,再引入 interrupt + checkpointer。

import { generateText, jsonSchema, Output, type JSONSchema7 } from "ai"
import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { getAgentModel } from "@/lib/ai/agent-model"
import type { ScriptAsset, Shot } from "./types"

const MAX_REVISIONS = 1

type RawAsset = { kind: ScriptAsset["kind"]; name: string; description: string }
type RawShot = Omit<Shot, "id" | "prompt">
type Critique = { needsRevision: boolean; issues: string[]; suggestions: string }

/* ── 结构化输出的 JSON Schema(strict) ── */

const ASSET_ITEM: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "name", "description"],
  properties: {
    kind: { type: "string", enum: ["character", "scene", "prop"], description: "人物 / 场景 / 道具" },
    name: { type: "string", description: "规范名,简短唯一,镜头描述里逐字引用与高亮" },
    description: { type: "string", description: "具象可画的外观设定,为后续定妆/场景图服务" },
  },
}

const SHOT_ITEM: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["duration", "scene", "shotSize", "mood", "dialogue", "sfx", "camera"],
  properties: {
    duration: { type: "number", description: "镜头时长(秒),3–10" },
    scene: { type: "string", description: "画面描述;用到的资产用其规范名(逐字)" },
    shotSize: { type: "string", description: "景别(远景/全景/中景/近景/特写…)" },
    mood: { type: "string", description: "光影氛围(时间/色调/光线/情绪)" },
    dialogue: { type: "string", description: "对白/旁白,格式「角色:台词」;没有则空字符串" },
    sfx: { type: "string", description: "音效" },
    camera: { type: "string", description: "运镜" },
  },
}

const ASSETS_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["assets"],
  properties: { assets: { type: "array", description: "提炼的资产(仅关键实体)", items: ASSET_ITEM } },
}

const SHOTS_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["shots"],
  properties: { shots: { type: "array", description: "分镜列表,按叙事顺序", items: SHOT_ITEM } },
}

const CRITIQUE_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["needsRevision", "issues", "suggestions"],
  properties: {
    needsRevision: { type: "boolean", description: "有明显问题需要修订则 true" },
    issues: { type: "array", items: { type: "string" }, description: "问题清单" },
    suggestions: { type: "string", description: "给修订环节的具体改进建议" },
  },
}

/* ── 各步专业系统提示词 ── */

const ASSET_SYSTEM = `你是影视概念设计 + 角色设定师。给你一段剧本,提炼后续要反复出现、需要统一视觉形象的实体,分三类:人物(character)、场景(scene)、道具(prop)。
- 只收录关键实体,别把每个名词都做成资产。
- name:规范名,简短、唯一、稳定(后续所有镜头都用它逐字指代)。给主角、关键机甲/生物起有辨识度的名字。
- description:具象、可画的外观设定,服务后续定妆图/场景图。人物写外形/体态/服装/材质/年龄/气质;场景写环境/时代/天气/光线/标志物;道具写外观/材质/功能。写视觉事实,禁止「很酷」「震撼」这类空泛形容。
全程中文,严格按结构输出。`

const SHOT_SYSTEM = `你是资深短视频分镜导演。给你【剧本】和已定义的【资产表】,把剧本拆成竖屏短视频分镜。
- 总时长约 60–120 秒,单镜 3–10 秒,镜头数由剧情复杂度决定(约 12–30 个),不要硬凑。
- 叙事顺序推进,因果连贯;开场用抓人的画面,结尾克制收束。
- 每个镜头:
  · scene 画面描述:具体可拍(主体动作 + 环境 + 关键视觉);凡用到人物/场景/道具必须使用【资产表】里的规范名(逐字)。
  · shotSize 景别:远景/全景/中景/中近景/近景/特写/大特写;全片景别要有节奏变化。
  · mood 光影氛围;dialogue 对白/旁白(「角色:台词」,无则空串);sfx 音效;camera 运镜(推/拉/摇/移/跟/升降/手持/固定,服务叙事,别每镜都动)。
全程中文,严格按结构输出。`

const CRITIQUE_SYSTEM = `你是严格的剧本统筹 / 审片。给你【剧本】【资产表】【分镜】,找出问题并判断是否需要修订。重点检查:
1. 资产名漂移:分镜里出现了资产表之外的新人物/场景/道具名,或该用规范名却没用。
2. 景别是否单调(长时间同一景别),运镜是否过度(几乎每镜都在动)。
3. 因果 / 连贯:镜头之间是否断裂,是否漏掉关键情节。
4. 镜头数与单镜时长是否合理,总时长是否落在 60–120 秒。
5. 开场是否抓人、结尾是否克制。
输出 issues(问题清单)、suggestions(给修订的具体建议)、needsRevision(有明显问题则 true;若已经不错则 false)。全程中文。`

const REVISE_SYSTEM = `你是资深短视频分镜导演。根据【校对意见】修订【当前分镜】,产出改进后的完整分镜列表。
修复指出的问题:统一资产规范名、丰富景别与运镜节奏、补齐因果、调整镜头数/时长、强化开场与结尾。保持与【剧本】【资产表】一致。
全程中文,严格按结构输出完整的 shots(不是增量,是修订后的全量)。`

/* ── 模型调用(结构化)── */

async function llmObject<T>(model: string | undefined, system: string, prompt: string, schema: JSONSchema7): Promise<T> {
  const result = await generateText({
    model: getAgentModel(model),
    system,
    prompt,
    temperature: 0.8,
    output: Output.object({ schema: jsonSchema<T>(schema) }),
  })
  return result.output
}

const block = (title: string, body: string) => `【${title}】\n${body}`
const assetsJson = (assets: RawAsset[]) => JSON.stringify(assets, null, 2)
const shotsJson = (shots: RawShot[]) => JSON.stringify(shots, null, 2)

/* ── LangGraph 状态 + 节点 ── */

const State = Annotation.Root({
  script: Annotation<string>(),
  instruction: Annotation<string>(),
  model: Annotation<string | undefined>(),
  assets: Annotation<RawAsset[]>({ reducer: (_, n) => n, default: () => [] }),
  shots: Annotation<RawShot[]>({ reducer: (_, n) => n, default: () => [] }),
  critique: Annotation<Critique | null>({ reducer: (_, n) => n, default: () => null }),
  revisions: Annotation<number>({ reducer: (_, n) => n, default: () => 0 }),
})
type StoryboardState = typeof State.State

async function extractAssets(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const prompt = [
    block("剧本", state.script),
    state.instruction ? block("额外要求", state.instruction) : "",
  ]
    .filter(Boolean)
    .join("\n\n")
  const out = await llmObject<{ assets: RawAsset[] }>(state.model, ASSET_SYSTEM, prompt, ASSETS_SCHEMA)
  return { assets: out.assets ?? [] }
}

async function generateShots(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const prompt = [
    block("剧本", state.script),
    block("资产表", assetsJson(state.assets)),
    state.instruction ? block("额外要求", state.instruction) : "",
  ]
    .filter(Boolean)
    .join("\n\n")
  const out = await llmObject<{ shots: RawShot[] }>(state.model, SHOT_SYSTEM, prompt, SHOTS_SCHEMA)
  return { shots: out.shots ?? [] }
}

async function review(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const prompt = [
    block("剧本", state.script),
    block("资产表", assetsJson(state.assets)),
    block("分镜", shotsJson(state.shots)),
  ].join("\n\n")
  const out = await llmObject<Critique>(state.model, CRITIQUE_SYSTEM, prompt, CRITIQUE_SCHEMA)
  return { critique: out }
}

async function revise(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const c = state.critique
  const critiqueText = c ? `${c.suggestions}\n${(c.issues ?? []).map((x) => `- ${x}`).join("\n")}` : ""
  const prompt = [
    block("剧本", state.script),
    block("资产表", assetsJson(state.assets)),
    block("当前分镜", shotsJson(state.shots)),
    block("校对意见", critiqueText),
  ].join("\n\n")
  const out = await llmObject<{ shots: RawShot[] }>(state.model, REVISE_SYSTEM, prompt, SHOTS_SCHEMA)
  return { shots: out.shots?.length ? out.shots : state.shots, revisions: state.revisions + 1 }
}

function afterReview(state: StoryboardState): "revise" | typeof END {
  return state.critique?.needsRevision && state.revisions < MAX_REVISIONS ? "revise" : END
}

const graph = new StateGraph(State)
  .addNode("extractAssets", extractAssets)
  .addNode("generateShots", generateShots)
  .addNode("review", review)
  .addNode("revise", revise)
  .addEdge(START, "extractAssets")
  .addEdge("extractAssets", "generateShots")
  .addEdge("generateShots", "review")
  .addConditionalEdges("review", afterReview, ["revise", END])
  .addEdge("revise", "review")
  .compile()

/* ── 对外:流式生成(逐步进度 + 最终结果)── */

const STEP_LABELS: Record<string, string> = {
  extractAssets: "提炼人物 / 场景 / 道具",
  generateShots: "拆分镜头 · 景别 · 运镜 · 光影",
  review: "整体校对",
  revise: "按校对意见修订",
}

export type StoryboardEvent =
  | { type: "step"; node: string; label: string }
  | { type: "result"; assets: ScriptAsset[]; shots: Shot[] }

/// 跑图,逐节点吐进度,最后吐一次带 id 的结果。
export async function* streamStoryboard(input: {
  script: string
  instruction?: string
  model?: string
}): AsyncGenerator<StoryboardEvent> {
  let assets: RawAsset[] = []
  let shots: RawShot[] = []

  const stream = await graph.stream(
    { script: input.script, instruction: input.instruction ?? "", model: input.model },
    { streamMode: "updates" },
  )

  for await (const chunk of stream) {
    for (const [node, update] of Object.entries(chunk as Record<string, Partial<StoryboardState>>)) {
      if (update?.assets) assets = update.assets
      if (update?.shots) shots = update.shots
      const label = STEP_LABELS[node]
      if (label) yield { type: "step", node, label }
    }
  }

  yield {
    type: "result",
    assets: assets.map((a, i) => ({ id: `a${i + 1}`, kind: a.kind, name: a.name, description: a.description })),
    shots: shots.map((s, i) => ({
      id: String(i + 1),
      duration: s.duration,
      scene: s.scene,
      shotSize: s.shotSize,
      mood: s.mood,
      dialogue: s.dialogue,
      sfx: s.sfx,
      camera: s.camera,
    })),
  }
}
