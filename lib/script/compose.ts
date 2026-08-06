// 阶段3(合成提示词):单个分镜 → { 分镜图提示词, 视频运动提示词 }。
// 结构化让模型出三块(imagePrompt / cast / segments),「参考图使用规则」是固定文案由代码拼接,
// 不让模型复述(省 token、防走样)。技巧(compose 步,DB)由路由解析成正文传入。服务端专用。

import { generateText, jsonSchema, Output, type JSONSchema7 } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import { appendSkills, composeUser } from "./prompts"
import { getPromptBody } from "@/lib/prompts/store"
import type { ScriptAsset, Shot } from "./types"

const COMPOSE_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["imagePrompt", "cast", "prevDesc", "segments", "constraints"],
  properties: {
    imagePrompt: { type: "string", description: "分镜图提示词(首帧生图):一段话 + 结尾 [视觉风格: …] 块" },
    cast: { type: "string", description: "出场角色 / 背景场景 小节(固定格式,资产 @规范名)" },
    prevDesc: { type: "string", description: "前一个分镜的一两句描述(画面+运镜);第 1 镜输出空字符串" },
    segments: { type: "string", description: "分段描述:N-M秒(首尾相接覆盖整镜)+ 画面/禁止/约束/站位与朝向/运镜/音效" },
    constraints: { type: "string", description: "输出约束:3–6 条编号硬约束(体量/外观锚点/光线/禁动作)" },
  },
}

type RawCompose = { imagePrompt: string; cast: string; prevDesc: string; segments: string; constraints: string }

/// 镜头喂给模型的投影(剔除与创作无关的字段:旧提示词、图 URL)
function shotView(s: Shot) {
  return {
    镜号: s.id,
    duration: s.duration,
    scene: s.scene,
    shotSize: s.shotSize,
    mood: s.mood,
    dialogue: s.dialogue,
    sfx: s.sfx,
    camera: s.camera,
  }
}

/// 从已合成的分镜图提示词里抽出 [视觉风格: …] 块 —— 全片氛围锁,后续镜头逐字沿用
export function extractStyleLock(imagePrompt?: string): string | undefined {
  if (!imagePrompt) return undefined
  const m = imagePrompt.match(/\[视觉风格[::][\s\S]*?\]/)
  return m?.[0]
}

export async function composeShotPrompts(input: {
  shot: Shot
  prevShot?: Shot // 上一镜(含其已合成提示词):承接光线/站位/出入画方向
  nextShot?: Shot // 下一镜:为它留衔接
  story?: string // 剧本(世界观与前后剧情)
  assets: ScriptAsset[]
  model?: string
  skills?: string[] // compose 步技巧正文(已由路由把 id 换成 body)
  instruction?: string
}): Promise<{ imagePrompt: string; videoPrompt: string }> {
  const assets = input.assets.map((a) => ({ kind: a.kind, name: a.name, description: a.description }))
  // 氛围锁:优先取上一镜已合成的视觉风格块(第 1 镜没有 → 模型自拟,之后整片沿用)
  const styleLock = extractStyleLock(input.prevShot?.imagePrompt)

  const prevBlock = input.prevShot
    ? JSON.stringify(shotView(input.prevShot), null, 2) +
      (input.prevShot.imagePrompt ? `\n上一镜已合成的分镜图提示词:\n${input.prevShot.imagePrompt}` : "")
    : undefined

  const result = await generateText({
    model: getAgentModel(input.model),
    system: appendSkills(await getPromptBody("canvas.compose.system"), input.skills),
    prompt: composeUser({
      shot: JSON.stringify(shotView(input.shot), null, 2),
      assets: JSON.stringify(assets, null, 2),
      story: input.story,
      styleLock,
      prevShot: prevBlock,
      nextShot: input.nextShot ? JSON.stringify(shotView(input.nextShot), null, 2) : undefined,
      instruction: input.instruction,
    }),
    output: Output.object({ schema: jsonSchema<RawCompose>(COMPOSE_SCHEMA) }),
  })

  const o = result.output
  // 末尾风格块:优先取本镜 imagePrompt 里的 [视觉风格](= 全片风格锁),拼到视频提示词结尾
  const styleBlock = extractStyleLock(o.imagePrompt) ?? styleLock
  const videoPrompt = [
    o.cast.trim(),
    "---",
    `参考图使用规则:\n${await getPromptBody("canvas.refRules")}`,
    "---",
    ...(o.prevDesc.trim() ? [`前一个分镜描述:\n${o.prevDesc.trim()}`, "---"] : []),
    `当前分镜的分段描述:\n${o.segments.trim()}`,
    "---",
    `输出约束:\n${o.constraints.trim()}`,
    ...(styleBlock ? [styleBlock] : []),
  ].join("\n\n")
  return { imagePrompt: o.imagePrompt.trim(), videoPrompt }
}
