// 阶段1(确认镜头)的 AI 生成:剧本 → { 资产, 分镜 }。
// 用仓库已验证的结构化输出路径(generateText + Output.object + jsonSchema,对 Evolink 各族可用)。
// 服务端专用(仅被 storyboard 路由引用),可静态引入 ai SDK。

import { generateText, jsonSchema, Output, type JSONSchema7 } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import type { ScriptAsset, Shot } from "./types"

const SYSTEM = `你是资深短视频分镜导演,兼视觉概念设计。用户给你一段剧本 / 故事,你要把它转成可直接进入 AI 生图 / 生视频流程的分镜脚本。

分两步,在一次输出里完成:

一、提炼资产(assets)
- 通读剧本,找出「反复出现」或「视觉关键」的实体,分三类:人物(character)、场景(scene)、道具(prop)。
- 不要把每个名词都做成资产;只收录后续需要反复引用、需要统一形象的实体。
- 每个资产:
  · name:规范名,简短、唯一、稳定。之后所有镜头描述都用这个名字逐字指代(便于引用与高亮)。给主角、关键机甲/生物等起有辨识度的名字。
  · description:具象、可画的外观描述,为后续「定妆图 / 场景图」服务。人物写外形/体态/服装/材质/年龄/气质;场景写环境/时代/天气/光线/标志物;道具写外观/材质/功能。写具体的视觉事实,禁止「很酷」「震撼」这类空泛形容。

二、拆分镜(shots)
- 面向竖屏短视频。总时长约 60–120 秒;单镜头 3–10 秒;镜头数量由剧情复杂度自行决定(通常 12–30 个),不要硬凑。
- 按叙事顺序推进,因果连贯;开场用一个抓人的画面,结尾克制收束。
- 每个镜头:
  · scene(画面描述):具体可拍——主体动作 + 环境 + 关键视觉细节。凡用到人物/场景/道具,必须使用其资产规范名(逐字)。写画面,不要写抽象情绪。
  · shotSize(景别):远景 / 全景 / 中景 / 中近景 / 近景 / 特写 / 大特写。全片景别要有节奏变化,别一直同一个。
  · mood(光影氛围):时间、色调、光线方向、情绪。
  · dialogue(对白·旁白):有台词写「角色名:台词」,多句换行;没有就空字符串。
  · sfx(音效):环境声、动作拟音、关键音效。
  · camera(运镜):推 / 拉 / 摇 / 移 / 跟 / 升降 / 手持 / 固定 等,配合具体运动描述。运镜服务于叙事,不要每个镜头都在动。

全程中文。严格按给定结构输出,不要输出结构外的任何解释。`

/// 结构化输出的 JSON Schema(strict:所有字段 required + 关闭额外属性)
const STORYBOARD_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["assets", "shots"],
  properties: {
    assets: {
      type: "array",
      description: "从剧本提炼的资产(仅反复出现或视觉关键的实体)",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "name", "description"],
        properties: {
          kind: { type: "string", enum: ["character", "scene", "prop"], description: "人物 / 场景 / 道具" },
          name: { type: "string", description: "规范名,简短唯一,镜头描述里逐字引用与高亮" },
          description: { type: "string", description: "具象可画的外观描述,为后续定妆/场景图服务" },
        },
      },
    },
    shots: {
      type: "array",
      description: "分镜列表,按叙事顺序",
      items: {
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
      },
    },
  },
}

type RawAsset = { kind: ScriptAsset["kind"]; name: string; description: string }
type RawShot = Omit<Shot, "id" | "prompt">
type RawStoryboard = { assets: RawAsset[]; shots: RawShot[] }

/// 剧本 → { 资产, 分镜 }。instruction 为可选的额外要求(如时长/风格/侧重)。
export async function generateStoryboard(input: {
  script: string
  instruction?: string
  model?: string
}): Promise<{ assets: ScriptAsset[]; shots: Shot[] }> {
  const prompt = [
    "【剧本 / 故事】",
    input.script.trim(),
    input.instruction?.trim() ? `\n【额外要求】\n${input.instruction.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n")

  const result = await generateText({
    model: getAgentModel(input.model),
    system: SYSTEM,
    prompt,
    temperature: 0.8,
    output: Output.object({ schema: jsonSchema<RawStoryboard>(STORYBOARD_SCHEMA) }),
  })

  const object = result.output
  const assets: ScriptAsset[] = (object.assets ?? []).map((a, i) => ({
    id: `a${i + 1}`,
    kind: a.kind,
    name: a.name,
    description: a.description,
  }))
  const shots: Shot[] = (object.shots ?? []).map((s, i) => ({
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
