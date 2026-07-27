// 阶段1(确认镜头)的生成:LangGraph 编排的多步「分镜工作流」。
//   提炼资产 → 生成分镜 → 校对 →(需要则)修订↺校对 → 结束
// LangGraph 只负责编排(状态/条件/反思循环);每个节点内部仍用仓库已验证的
// AI SDK + Evolink 路径(generateText + Output.object + jsonSchema)做模型调用,
// 各族(GPT/Claude/Gemini)的分派照旧由 getAgentModel 处理。
// 提示词全在 ./prompts(本功能核心,反复调优);本文件只管编排与结构。
// 服务端专用(仅被 storyboard 路由引用)。反思上限 1 次,控制延迟。非流式(invoke)。
// 后续要「生成中途停下等用户改」时,再引入 interrupt + checkpointer。

import { generateText, jsonSchema, Output, type JSONSchema7 } from "ai"
import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { getAgentModel } from "@/lib/ai/agent-model"
import { SHOT_SIZES, type ScriptAsset, type Shot } from "./types"
import {
  appendSkills,
  assembleSystem,
  ASSET_IMAGE_SYSTEM,
  assetImageUser,
  ASSET_SYSTEM,
  assetUser,
  CRITIQUE_SYSTEM,
  critiqueUser,
  REVISE_SYSTEM,
  reviseUser,
  SHOT_SYSTEM,
  shotUser,
} from "./prompts"
import { DEFAULT_STYLE, getStylePack } from "./styles/registry"

const styleCraft = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("\n\n")

const MAX_REVISIONS = 1

type RawAsset = { kind: ScriptAsset["kind"]; name: string; description: string; imagePrompt?: string }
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
    shotSize: { type: "string", enum: [...SHOT_SIZES], description: "景别(枚举)" },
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

const ASSET_IMAGE_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["prompts"],
  properties: {
    prompts: {
      type: "array",
      description: "每个资产一条生图提示词",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "imagePrompt"],
        properties: {
          name: { type: "string", description: "资产规范名(与输入逐字一致,用于回填)" },
          imagePrompt: { type: "string", description: "该资产的生图提示词" },
        },
      },
    },
  },
}

/* ── 模型调用(结构化)+ 序列化 ── */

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

const assetsJson = (assets: RawAsset[]) => JSON.stringify(assets, null, 2)
const shotsJson = (shots: RawShot[]) => JSON.stringify(shots, null, 2)

/* ── LangGraph 状态 + 节点 ── */

const State = Annotation.Root({
  script: Annotation<string>(),
  instruction: Annotation<string>(),
  model: Annotation<string | undefined>(),
  style: Annotation<string | undefined>(),
  // 每步选中的技巧正文(DB 技巧库 body,已由路由把 id 换成 body)
  skills: Annotation<{ script?: string[]; shots?: string[]; image?: string[] }>({
    reducer: (_, n) => n,
    default: () => ({}),
  }),
  assets: Annotation<RawAsset[]>({ reducer: (_, n) => n, default: () => [] }),
  shots: Annotation<RawShot[]>({ reducer: (_, n) => n, default: () => [] }),
  critique: Annotation<Critique | null>({ reducer: (_, n) => n, default: () => null }),
  revisions: Annotation<number>({ reducer: (_, n) => n, default: () => 0 }),
})
type StoryboardState = typeof State.State

async function extractAssets(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const pack = getStylePack(state.style)
  const out = await llmObject<{ assets: RawAsset[] }>(
    state.model,
    appendSkills(assembleSystem(ASSET_SYSTEM, pack.tone, pack.examples?.assets), state.skills?.script),
    assetUser({ script: state.script, instruction: state.instruction }),
    ASSETS_SCHEMA,
  )
  return { assets: out.assets ?? [] }
}

async function generateShots(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const pack = getStylePack(state.style)
  const out = await llmObject<{ shots: RawShot[] }>(
    state.model,
    appendSkills(assembleSystem(SHOT_SYSTEM, styleCraft(pack.tone, pack.shotCraft), pack.examples?.shots), state.skills?.shots),
    shotUser({ script: state.script, assets: assetsJson(state.assets), instruction: state.instruction }),
    SHOTS_SCHEMA,
  )
  return { shots: out.shots ?? [] }
}

async function review(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const out = await llmObject<Critique>(
    state.model,
    CRITIQUE_SYSTEM,
    critiqueUser({ script: state.script, assets: assetsJson(state.assets), shots: shotsJson(state.shots) }),
    CRITIQUE_SCHEMA,
  )
  return { critique: out }
}

async function revise(state: StoryboardState): Promise<Partial<StoryboardState>> {
  const pack = getStylePack(state.style)
  const c = state.critique
  const critique = c ? `${c.suggestions}\n${(c.issues ?? []).map((x) => `- ${x}`).join("\n")}` : ""
  const out = await llmObject<{ shots: RawShot[] }>(
    state.model,
    appendSkills(assembleSystem(REVISE_SYSTEM, styleCraft(pack.tone, pack.shotCraft)), state.skills?.shots),
    reviseUser({ script: state.script, assets: assetsJson(state.assets), shots: shotsJson(state.shots), critique }),
    SHOTS_SCHEMA,
  )
  return { shots: out.shots?.length ? out.shots : state.shots, revisions: state.revisions + 1 }
}

// 为每个资产写生图提示词(阶段2 AI 生图用)。只需 assets,放在分镜流程之后。
async function craftAssetPrompts(state: StoryboardState): Promise<Partial<StoryboardState>> {
  if (state.assets.length === 0) return {}
  const pack = getStylePack(state.style)
  const out = await llmObject<{ prompts: { name: string; imagePrompt: string }[] }>(
    state.model,
    appendSkills(assembleSystem(ASSET_IMAGE_SYSTEM, pack.assetImageCraft, pack.examples?.assetImage), state.skills?.image),
    assetImageUser({ assets: assetsJson(state.assets) }),
    ASSET_IMAGE_SCHEMA,
  )
  const byName = new Map((out.prompts ?? []).map((p) => [p.name, p.imagePrompt]))
  return {
    assets: state.assets.map((a, i) => ({
      ...a,
      imagePrompt: byName.get(a.name) ?? out.prompts?.[i]?.imagePrompt ?? a.imagePrompt,
    })),
  }
}

function afterReview(state: StoryboardState): "revise" | "craftAssetPrompts" {
  return state.critique?.needsRevision && state.revisions < MAX_REVISIONS ? "revise" : "craftAssetPrompts"
}

const graph = new StateGraph(State)
  .addNode("extractAssets", extractAssets)
  .addNode("generateShots", generateShots)
  .addNode("review", review)
  .addNode("revise", revise)
  .addNode("craftAssetPrompts", craftAssetPrompts)
  .addEdge(START, "extractAssets")
  .addEdge("extractAssets", "generateShots")
  .addEdge("generateShots", "review")
  .addConditionalEdges("review", afterReview, ["revise", "craftAssetPrompts"])
  .addEdge("revise", "review")
  .addEdge("craftAssetPrompts", END)
  .compile()

/* ── 对外:剧本 → { 资产, 分镜 }(跑完整图,非流式)── */

export async function generateStoryboard(input: {
  script: string
  instruction?: string
  model?: string
  style?: string
  skills?: { script?: string[]; shots?: string[]; image?: string[] } // 已解析成 body
}): Promise<{ assets: ScriptAsset[]; shots: Shot[] }> {
  const final = await graph.invoke({
    script: input.script,
    instruction: input.instruction ?? "",
    model: input.model,
    style: input.style ?? DEFAULT_STYLE,
    skills: input.skills ?? {},
  })

  const assets: ScriptAsset[] = (final.assets ?? []).map((a, i) => ({
    id: `a${i + 1}`,
    kind: a.kind,
    name: a.name,
    description: a.description,
    imagePrompt: a.imagePrompt,
  }))
  const shots: Shot[] = (final.shots ?? []).map((s, i) => ({
    id: String(i + 1),
    duration: s.duration,
    scene: s.scene,
    shotSize: s.shotSize,
    mood: s.mood,
    dialogue: s.dialogue,
    sfx: s.sfx,
    camera: s.camera,
  }))
  return { assets, shots }
}
