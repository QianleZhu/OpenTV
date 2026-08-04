// 代入式故事视频管线(LangGraph)。
//
//   剧本 → 自评 → 修订↺ → 抽角色 → 定妆图 → 画面描述 → fan-out 场景图 → 逐句配音
//
// LangGraph 只做**编排**(状态 / 分支 / 反思回环);每次模型调用仍走 AI SDK + Evolink
// (getAgentModel),和创作侧 lib/script/storyboard.ts 同一条纪律。
//
// ## 为什么有「定妆图」这一步
//
// 同一个角色一集里出现几十次,**纯文生图每张脸都不一样** —— 整支视频直接没法看。
// 所以先生成一张定妆图(中性姿势、干净背景),后续每张场景图都把它当参考图传进去。
// 这是这类视频能不能做的前提,不是画质优化。
//
// 服务端专用。生图是长任务,整条管线通过 onEvent 逐步回吐进度,由路由转成 NDJSON ——
// 用户能看着视频「逐渐成片」,而不是干等几分钟。
import "server-only"

import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { Output, jsonSchema, streamText, type JSONSchema7 } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import { generateSceneImage } from "./image"
import { synthesizeLine } from "./tts"
import {
  newCharacterId,
  newLineId,
  newSceneId,
  type Character,
  type Scene,
  type ShowSettings,
  type StylePack,
} from "@/lib/video-dsl/schema"
import {
  buildCharacterSheetPrompt,
  buildImagePrompt,
  stylePackSpec,
} from "@/lib/video-dsl/style-packs"
import {
  CHARACTERS_SYSTEM,
  CRITIQUE_SYSTEM,
  REVISE_SYSTEM,
  SCENE_IMAGE_SYSTEM,
  SCRIPT_SYSTEM,
  charactersUser,
  critiqueUser,
  reviseUser,
  sceneImageUser,
  scriptUser,
} from "./prompts"

/// 反思上限。1 次足够去掉空话和长句,再多只是拖延迟(创作侧同一结论)。
const MAX_REVISIONS = 1

/// 生图并发。保守取 2:供应商有并发限制,一次打十几个请求出错就是一大片。
///
/// ⚠️ 更正一个先前的误判:曾把「9 张挂 4 张」归因为并发撞限流,但后来定妆图**串行**
/// 跑也连失败,说明那批失败至少有一部分是确定性的(内容被拒),不是并发导致的。
/// 并发留在 2 是出于稳妥,不是因为已经证明 3 会超限。
const IMAGE_CONCURRENCY = 2

/// 配音并发。比生图高一些:单句 TTS 比生图轻得多,但仍别打太满。
const TTS_CONCURRENCY = 3

/// 阶段 = 人工审核的闸门粒度。切在「即将花更多钱」之前:
///   script(免费产物)→ 闸 → characters(几张定妆图)→ 闸 → render(十几张插画+配音)
/// 定妆那道闸最值:定妆图错了,后面所有插画全白花。
export type PhaseId = "script" | "characters" | "render"

const PHASE_ORDER: PhaseId[] = ["script", "characters", "render"]

export function nextPhase(phase: PhaseId): PhaseId | null {
  const i = PHASE_ORDER.indexOf(phase)
  return PHASE_ORDER[i + 1] ?? null
}

/// 「代入式故事」类型的制作计划。这是**类型声明的一部分**:将来接 Seedance 视频类型,
/// 它声明自己的一份 steps + phases,前端的 todo 卡片照渲染不误。
export const STORY_STEPS = [
  { id: "script", label: "写剧本", phase: "script" },
  { id: "review", label: "自评与修订", phase: "script" },
  { id: "characters", label: "角色定妆", phase: "characters" },
  { id: "images", label: "生成插画", phase: "render" },
  { id: "voiceover", label: "逐句配音", phase: "render" },
]

/* ── 进度事件 ── */

export type PipelineEvent =
  /// 开工时先把「计划」整个发出去 —— todo 列表由**服务端(类型)声明**,客户端只负责渲染。
  /// 这是「展示不写死视频类型」的关键:换一种类型 = 换一份 steps,前端一行不用改。
  | { type: "plan"; steps: { id: string; label: string }[] }
  /// 某一步开始执行。客户端按 plan 里的顺序,把它之前的步都标为完成。
  | { type: "step"; id: string; status: "active" }
  /// 一个阶段开始 / 结束。阶段 = 人工审核的闸门粒度:next 告诉客户端「下一段是什么」,
  /// 分段模式下客户端据此进入「等确认」状态 —— 这就是路线 B 的人在环:不用 checkpointer,
  /// 因为每步产物都已落库,库里的文档本身就是检查点。
  | { type: "phase"; phase: PhaseId }
  | { type: "phaseDone"; phase: PhaseId; next: PhaseId | null }
  | { type: "stage"; stage: string; message: string }
  | { type: "scenes"; scenes: Scene[]; message: string }
  | { type: "characters"; characters: Character[]; message: string }
  /// 定妆图生成好了 —— 角色一致性的锚
  | { type: "characterSheet"; characterId: string; url: string }
  /// 单张场景图回填:让画面一张一张长出来
  | { type: "image"; sceneId: string; url: string }
  /// 单句配音完成:带上实测时长,时间轴立刻按它重排
  | { type: "lineAudio"; sceneId: string; lineId: string; audioUrl: string; durationSec: number }
  | { type: "warn"; message: string }
  | { type: "done"; scenes: Scene[]; characters: Character[] }

export type OnEvent = (event: PipelineEvent) => void

/* ── 模型结构化输出 ── */

const SCRIPT_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      minItems: 1,
      maxItems: 30,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "kind", "headline", "lines"],
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["hook", "story"] },
          headline: { type: "string" },
          lines: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "text"],
              properties: { id: { type: "string" }, text: { type: "string" } },
            },
          },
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

const CHARACTERS_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["characters"],
  properties: {
    characters: {
      type: "array",
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "appearance"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          appearance: { type: "string" },
        },
      },
    },
  },
}

const SCENE_IMAGES_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "imagePrompt", "characterIds"],
        properties: {
          id: { type: "string" },
          imagePrompt: { type: "string" },
          characterIds: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
}

interface RawScene {
  id?: string
  kind?: string
  headline?: string
  lines?: { id?: string; text?: string }[]
}

interface Critique {
  needsRevision: boolean
  issues: string[]
  suggestions: string
}

async function llmObject<T>(
  chatModel: string | undefined,
  system: string,
  prompt: string,
  schema: JSONSchema7,
): Promise<T> {
  // 不下发 temperature:推理型模型只接受默认值,显式传会 400(创作侧踩过)。
  //
  // ⚠️ 必须用 streamText 而不是 generateText(2026-08-04 实测):
  // 深度推理模型(deepseek-v4-pro)一口气写整集剧本要思考很久,非流式请求在拿到
  // 完整回复前连接上一个字节都不动 —— 中间的网关/代理到 idle 超时(~60s)就把 socket
  // 掐了,报「Cannot connect to API: other side closed」,而且重试三次每次都死在同一刀。
  // 流式则推理 token 持续往回流,连接一直是活的。结果照样等完整对象(result.output),
  // 对调用方语义不变。
  const result = streamText({
    model: getAgentModel(chatModel || undefined),
    system,
    prompt,
    output: Output.object({ schema: jsonSchema<T>(schema) }),
  })
  return await result.output
}

/// 模型给的幕收敛成合法 Scene:补默认值、修正 kind、保证 id 稳定且唯一。
///
/// 为什么要保 id:人在右边的手改挂在 id 上。模型可能重复、可能给 "new-1" 这种占位,
/// 必须在这里统一成唯一真 id,否则修订一轮就把对应关系搞乱。
function normalizeScenes(raw: RawScene[]): Scene[] {
  const usedScene = new Set<string>()
  const usedLine = new Set<string>()

  return raw.map((r, i) => {
    let id = typeof r.id === "string" ? r.id.trim() : ""
    if (!id || id.startsWith("new") || usedScene.has(id)) id = newSceneId()
    usedScene.add(id)

    const kind: Scene["kind"] = r.kind === "hook" || i === 0 ? "hook" : "story"

    const lines = (r.lines ?? [])
      .map((l) => (l?.text ?? "").trim())
      .filter(Boolean)
      .map((text, j) => {
        let lid = typeof r.lines?.[j]?.id === "string" ? r.lines[j].id!.trim() : ""
        if (!lid || lid.startsWith("new") || usedLine.has(lid)) lid = newLineId()
        usedLine.add(lid)
        return { id: lid, text }
      })

    return {
      id,
      kind,
      headline: (r.headline ?? "").trim(),
      imagePrompt: "",
      characterIds: [],
      lines,
      // hook 没有旁白,给个固定停留;story 幕的时长由 lines 决定,这个值用不上
      durationSec: kind === "hook" ? 2.5 : 3,
      transition: (kind === "hook" ? "cut" : "fade") as Scene["transition"],
    }
  })
}

const scenesJson = (scenes: Scene[]) =>
  JSON.stringify(
    scenes.map((s) => ({
      id: s.id,
      kind: s.kind,
      headline: s.headline,
      lines: s.lines.map((l) => ({ id: l.id, text: l.text })),
    })),
    null,
    2,
  )

const charactersJson = (cs: Character[]) =>
  JSON.stringify(cs.map((c) => ({ id: c.id, name: c.name, appearance: c.appearance })), null, 2)

/* ── LangGraph 状态 ── */

const State = Annotation.Root({
  topic: Annotation<string>(),
  extra: Annotation<string | undefined>(),
  style: Annotation<StylePack>(),
  aspect: Annotation<ShowSettings["aspect"]>(),
  targetSeconds: Annotation<number>(),
  voice: Annotation<string | undefined>(),
  /// 文字模型(规范 ID,节目设定);空/未设 = 注册表默认
  chatModel: Annotation<string | undefined>(),
  /// 节目已有的角色库。命中同名角色就复用定妆图,不重复生成 ——
  /// 这是**跨集**一致性:同一个主角在第 1 集和第 40 集必须是同一张脸。
  existingCharacters: Annotation<Character[]>({ reducer: (_, n) => n, default: () => [] }),
  /// 定妆返工的用户反馈(「妈妈太年轻了」)。只在重跑 characters 阶段时有值:
  /// 被反馈点名的角色改 appearance 并重生成定妆图,其余原样保留(不多花一分钱)。
  characterFeedback: Annotation<string | undefined>(),
  /// 跳过 AI 配音(节目设定 autoVoiceover=false):用户去剪映自己配,
  /// 时长回落到按字数估算,字幕照常。
  skipVoiceover: Annotation<boolean | undefined>(),
  projectId: Annotation<string>(),
  onEvent: Annotation<OnEvent>(),

  scenes: Annotation<Scene[]>({ reducer: (_, n) => n, default: () => [] }),
  characters: Annotation<Character[]>({ reducer: (_, n) => n, default: () => [] }),
  critique: Annotation<Critique | null>({ reducer: (_, n) => n, default: () => null }),
  revisions: Annotation<number>({ reducer: (_, n) => n, default: () => 0 }),
})

type PipelineState = typeof State.State

/* ── 节点 ── */

async function script(state: PipelineState): Promise<Partial<PipelineState>> {
  state.onEvent({ type: "step", id: "script", status: "active" })
  state.onEvent({ type: "stage", stage: "script", message: "正在写剧本…" })
  const out = await llmObject<{ scenes: RawScene[] }>(
    state.chatModel,
    SCRIPT_SYSTEM(stylePackSpec(state.style), state.targetSeconds),
    scriptUser(state.topic, state.extra),
    SCRIPT_SCHEMA,
  )
  const scenes = normalizeScenes(out.scenes ?? [])
  const lineCount = scenes.reduce((n, s) => n + s.lines.length, 0)
  // 剧本一出来就抛给前端:此刻已经能预览一支「有字幕没画面」的视频了,不用等图
  state.onEvent({ type: "scenes", scenes, message: `${scenes.length} 幕 / ${lineCount} 句` })
  return { scenes }
}

async function review(state: PipelineState): Promise<Partial<PipelineState>> {
  state.onEvent({ type: "step", id: "review", status: "active" })
  state.onEvent({ type: "stage", stage: "review", message: "正在自评剧本…" })
  const critique = await llmObject<Critique>(
    state.chatModel,
    CRITIQUE_SYSTEM,
    critiqueUser(scenesJson(state.scenes)),
    CRITIQUE_SCHEMA,
  )
  return { critique }
}

async function revise(state: PipelineState): Promise<Partial<PipelineState>> {
  const c = state.critique
  state.onEvent({ type: "stage", stage: "revise", message: "按自评意见修订…" })
  const critique = c ? `${c.suggestions}\n${(c.issues ?? []).map((x) => `- ${x}`).join("\n")}` : ""
  const out = await llmObject<{ scenes: RawScene[] }>(
    state.chatModel,
    REVISE_SYSTEM(stylePackSpec(state.style)),
    reviseUser(scenesJson(state.scenes), critique),
    SCRIPT_SCHEMA,
  )
  const scenes = out.scenes?.length ? normalizeScenes(out.scenes) : state.scenes
  state.onEvent({ type: "scenes", scenes, message: "已按自评修订" })
  return { scenes, revisions: state.revisions + 1 }
}

function afterReview(state: PipelineState): "revise" | "done" {
  return state.critique?.needsRevision && state.revisions < MAX_REVISIONS ? "revise" : "done"
}

/// 抽角色 + 生成定妆图。**角色一致性的锚就在这一步。**
async function castCharacters(state: PipelineState): Promise<Partial<PipelineState>> {
  state.onEvent({ type: "step", id: "characters", status: "active" })
  state.onEvent({ type: "stage", stage: "characters", message: "正在设定角色…" })

  const feedback = state.characterFeedback?.trim() || undefined
  const out = await llmObject<{ characters: { id: string; name: string; appearance: string }[] }>(
    state.chatModel,
    CHARACTERS_SYSTEM,
    charactersUser(
      scenesJson(state.scenes),
      state.existingCharacters.length > 0 ? charactersJson(state.existingCharacters) : undefined,
      feedback,
    ),
    CHARACTERS_SCHEMA,
  )

  // 按**名字**认已有角色:模型每次生成的 id 都是新的,但「妈妈」还是那个「妈妈」。
  // 无反馈时命中就整条复用(含定妆图)—— 跨集同一张脸,也省一次生图。
  // 有反馈时只有 appearance 逐字未变的才复用:被点名修改的角色 appearance 变了 →
  // 掉出复用 → 只重生成那一张,没被点名的一分钱不多花。
  const known = new Map(state.existingCharacters.map((c) => [c.name.trim(), c]))
  const used = new Set<string>()
  const characters: Character[] = (out.characters ?? []).map((c) => {
    const name = (c.name ?? "").trim()
    const appearance = (c.appearance ?? "").trim()
    const hit = known.get(name)
    if (hit?.sheetUrl && (!feedback || hit.appearance.trim() === appearance)) {
      used.add(hit.id)
      return hit
    }
    if (hit) {
      // 同一个角色改了长相:保住 id(场景引用、跨集身份都挂在 id 上),换外观、丢旧定妆图
      used.add(hit.id)
      return { id: hit.id, name, appearance }
    }
    let id = (c.id ?? "").trim()
    if (!id || used.has(id)) id = newCharacterId()
    used.add(id)
    return { id, name, appearance }
  })

  state.onEvent({
    type: "characters",
    characters,
    message: `${characters.length} 个角色,正在生成定妆图…`,
  })

  // 定妆图串行生成:数量少(1-3 个),而且它是后续所有场景图的参考,
  // 必须先全部拿到再往下走 —— 这里是整条管线唯一真正的「屏障」。
  for (const c of characters) {
    if (c.sheetUrl) continue // 角色库里复用过来的,已经有定妆图
    try {
      const url = await generateSceneImage(state.projectId, {
        prompt: buildCharacterSheetPrompt(state.style, c.appearance || c.name),
        // 定妆图用方图:它只是参考,不进画面,方图对模型最友好
        aspect: "1:1",
        model: stylePackSpec(state.style).imageModel,
      })
      c.sheetUrl = url
      state.onEvent({ type: "characterSheet", characterId: c.id, url })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`[workflow] 角色「${c.name}」定妆图最终失败:`, error)
      // 定妆图失败不中断:退回纯文生图,代价是这个角色的形象会飘
      state.onEvent({
        type: "warn",
        message: `角色「${c.name}」的定妆图失败,该角色形象可能不一致:${reason}`,
      })
    }
  }

  state.onEvent({ type: "characters", characters, message: "定妆完成" })
  return { characters }
}

/// 画面描述 + 场景图。整条管线最慢的一步,所以逐张回吐。
async function images(state: PipelineState): Promise<Partial<PipelineState>> {
  const scenes = state.scenes
  if (scenes.length === 0) return {}

  state.onEvent({ type: "step", id: "images", status: "active" })
  state.onEvent({ type: "stage", stage: "imagePrompts", message: "正在构思每一幕的画面…" })
  const out = await llmObject<{
    scenes: { id: string; imagePrompt: string; characterIds: string[] }[]
  }>(
    state.chatModel,
    SCENE_IMAGE_SYSTEM,
    sceneImageUser(scenesJson(scenes), charactersJson(state.characters)),
    SCENE_IMAGES_SCHEMA,
  )

  // 按 id 对齐;模型偶尔漏 id,退回按下标对齐
  const byId = new Map((out.scenes ?? []).map((s) => [s.id, s]))
  const planned = scenes.map((s, i) => {
    const hit = byId.get(s.id) ?? out.scenes?.[i]
    return {
      ...s,
      imagePrompt: hit?.imagePrompt?.trim() || s.headline || s.lines[0]?.text || "",
      characterIds: (hit?.characterIds ?? []).filter((id) =>
        state.characters.some((c) => c.id === id),
      ),
    }
  })

  state.onEvent({ type: "scenes", scenes: planned, message: "画面构思完成,开始出图" })
  state.onEvent({
    type: "stage",
    stage: "images",
    message: `正在生成 ${planned.length} 张插画(每张十几秒,会逐张出现)…`,
  })

  const sheetOf = new Map(state.characters.filter((c) => c.sheetUrl).map((c) => [c.id, c.sheetUrl!]))
  const urls = new Map<string, string>()

  // 小并发窗口串着跑:供应商有并发限制,而且一次打十几个请求,出错就是一大片。
  for (let i = 0; i < planned.length; i += IMAGE_CONCURRENCY) {
    const batch = planned.slice(i, i + IMAGE_CONCURRENCY)
    await Promise.all(
      batch.map(async (scene, j) => {
        try {
          // 这一幕出场角色的定妆图当参考 —— 形象一致性就靠这个
          const refUrls = scene.characterIds
            .map((id) => sheetOf.get(id))
            .filter((u): u is string => Boolean(u))

          const url = await generateSceneImage(state.projectId, {
            prompt: buildImagePrompt(state.style, scene.imagePrompt),
            aspect: state.aspect,
            refUrls,
            model: stylePackSpec(state.style).imageModel,
          })
          urls.set(scene.id, url)
          // 一张一张回吐 —— 这是「逐渐成片」的关键
          state.onEvent({ type: "image", sceneId: scene.id, url })
        } catch (error) {
          // 单张失败不拖垮整条:该幕留空,渲染器显示「配图待生成」占位。
          // 这是 spec §3.5 说的「降级替代」在这条管线上的具体落地。
          const reason = error instanceof Error ? error.message : String(error)
          // 服务端也记一笔:只推 warn 给前端的话,日志里查不到任何线索
          console.error(`[workflow] 第 ${i + j + 1} 幕配图最终失败:`, error)
          state.onEvent({
            type: "warn",
            message: `第 ${i + j + 1} 幕配图失败(该幕暂时无图):${reason}`,
          })
        }
      }),
    )
  }

  const withImages = planned.map((s) => (urls.has(s.id) ? { ...s, imageUrl: urls.get(s.id) } : s))
  state.onEvent({ type: "scenes", scenes: withImages, message: "插画完成" })
  return { scenes: withImages }
}

/// 逐句配音。放在出图之后:用户最想判断的是画面,让它先到。
///
/// 每句单独合成,因为供应商不返回时间戳 —— 逐句才能拿到精确时长,字幕才对得齐。
async function voiceover(state: PipelineState): Promise<Partial<PipelineState>> {
  if (state.skipVoiceover) return {} // 节目关了 AI 配音:去剪映自己配
  const jobs = state.scenes.flatMap((s) => s.lines.map((l) => ({ sceneId: s.id, line: l })))
  if (jobs.length === 0) return {}

  state.onEvent({ type: "step", id: "voiceover", status: "active" })
  state.onEvent({
    type: "stage",
    stage: "voiceover",
    message: `正在配音 ${jobs.length} 句(逐句合成,时长会实时校准)…`,
  })

  const done = new Map<string, { audioUrl: string; durationSec: number }>()

  for (let i = 0; i < jobs.length; i += TTS_CONCURRENCY) {
    const batch = jobs.slice(i, i + TTS_CONCURRENCY)
    await Promise.all(
      batch.map(async ({ sceneId, line }) => {
        if (!line.text.trim()) return
        try {
          const r = await synthesizeLine(state.projectId, line.text, { voice: state.voice })
          done.set(line.id, r)
          // 逐句回吐:每来一句,时间轴就按真实时长重排一次
          state.onEvent({
            type: "lineAudio",
            sceneId,
            lineId: line.id,
            audioUrl: r.audioUrl,
            durationSec: r.durationSec,
          })
        } catch (error) {
          console.error(`[workflow] 配音失败(${line.id}):`, error)
          state.onEvent({
            type: "warn",
            // 降级说明白:这句没声音,但字幕还在,时长退回按字数估算
            message: `一句配音失败(字幕保留,时长按字数估算):${line.text.slice(0, 12)}…`,
          })
        }
      }),
    )
  }

  const withAudio = state.scenes.map((s) => ({
    ...s,
    lines: s.lines.map((l) => {
      const r = done.get(l.id)
      return r ? { ...l, audioUrl: r.audioUrl, durationSec: r.durationSec } : l
    }),
  }))

  return { scenes: withAudio }
}

/* ── 三段小图:每段是一个可独立执行的阶段,闸门在段与段之间 ──
   拆成三张而不是一张大图带开关:每张图各自 START→END,状态经由**库里的文档**跨段传递
   (每步产物都落库,文档本身就是检查点)—— 这正是不需要 checkpointer 的原因。
   将来上无人值守/断点恢复时,再把三段并回一张图、在段间放 interrupt()。 */

const scriptGraph = new StateGraph(State)
  .addNode("script", script)
  .addNode("review", review)
  .addNode("revise", revise)
  .addEdge(START, "script")
  .addEdge("script", "review")
  .addConditionalEdges("review", afterReview, { revise: "revise", done: END })
  .addEdge("revise", "review")
  .compile()

const charactersGraph = new StateGraph(State)
  .addNode("castCharacters", castCharacters)
  .addEdge(START, "castCharacters")
  .addEdge("castCharacters", END)
  .compile()

const renderGraph = new StateGraph(State)
  .addNode("images", images)
  .addNode("voiceover", voiceover)
  .addEdge(START, "images")
  .addEdge("images", "voiceover")
  .addEdge("voiceover", END)
  .compile()

// 三张编译产物的节点名泛型不同,没法收进一个 Record 类型 —— 我们只用 invoke,
// 且三张图共享同一个 State,按「输入部分状态 → 输出完整状态」收窄即可。
type PhaseGraph = { invoke: (state: Partial<PipelineState>) => Promise<PipelineState> }
const PHASE_GRAPHS: Record<PhaseId, PhaseGraph> = {
  script: scriptGraph as unknown as PhaseGraph,
  characters: charactersGraph as unknown as PhaseGraph,
  render: renderGraph as unknown as PhaseGraph,
}

export interface RunPhaseInput {
  projectId: string
  /// 跑哪一段;"all" = 三段连跑(全自动模式)
  phase: PhaseId | "all"
  /// 制作指令。只有 script 段需要;后两段的输入是库里已有的剧本
  topic?: string
  extra?: string
  style: StylePack
  aspect: ShowSettings["aspect"]
  /// 目标时长(秒)
  targetSeconds: number
  /// 旁白音色 ID;留空走默认
  voice?: string
  /// 文字模型(规范 ID);留空走注册表默认
  chatModel?: string
  /// 跳过 AI 配音(计划里也不显示配音步)
  skipVoiceover?: boolean
  /// 这一集当前的幕(characters / render 段的输入)
  initialScenes?: Scene[]
  /// 节目已有的角色库(跨集复用定妆图)
  existingCharacters?: Character[]
  /// 定妆返工反馈(只对 characters 段有意义)
  characterFeedback?: string
  onEvent: OnEvent
}

/// 跑一段或全部。调用方必须已在 withProjectAi 的凭证作用域里。
export async function runStoryPhase(
  input: RunPhaseInput,
): Promise<{ scenes: Scene[]; characters: Character[] }> {
  const phases: PhaseId[] = input.phase === "all" ? PHASE_ORDER : [input.phase]

  // 计划永远发**全量** steps(带 phase 归属):todo 卡片始终显示完整旅程,
  // 只是分段模式下每次请求只点亮其中一段。关了 AI 配音就别把配音步挂在计划里。
  input.onEvent({
    type: "plan",
    steps: input.skipVoiceover ? STORY_STEPS.filter((s) => s.id !== "voiceover") : STORY_STEPS,
  })

  let scenes: Scene[] = input.initialScenes ?? []
  let characters: Character[] = input.existingCharacters ?? []

  for (const phase of phases) {
    input.onEvent({ type: "phase", phase })
    const final = await PHASE_GRAPHS[phase].invoke({
      projectId: input.projectId,
      topic: input.topic ?? "",
      extra: input.extra,
      style: input.style,
      aspect: input.aspect,
      targetSeconds: input.targetSeconds,
      voice: input.voice,
      chatModel: input.chatModel,
      skipVoiceover: input.skipVoiceover,
      scenes,
      characters,
      existingCharacters: characters,
      characterFeedback: phase === "characters" ? input.characterFeedback : undefined,
      onEvent: input.onEvent,
    })
    scenes = final.scenes
    if (final.characters?.length) characters = final.characters
    // next 永远指「整条管线里的下一段」:分段模式下客户端据此进入等确认;全自动下它照样跑
    input.onEvent({ type: "phaseDone", phase, next: nextPhase(phase) })
  }

  input.onEvent({ type: "done", scenes, characters })
  return { scenes, characters }
}
