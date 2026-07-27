// 阶段3(合成提示词):单个分镜 → { 分镜图提示词, 视频运动提示词 }。
// 结构化让模型出三块(imagePrompt / cast / segments),「参考图使用规则」是固定文案由代码拼接,
// 不让模型复述(省 token、防走样)。技巧(compose 步,DB)由路由解析成正文传入。服务端专用。

import { generateText, jsonSchema, Output, type JSONSchema7 } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import { appendSkills, COMPOSE_SYSTEM, composeUser, REF_RULES } from "./prompts"
import type { ScriptAsset, Shot } from "./types"

const COMPOSE_SCHEMA: JSONSchema7 = {
  type: "object",
  additionalProperties: false,
  required: ["imagePrompt", "cast", "segments"],
  properties: {
    imagePrompt: { type: "string", description: "分镜图提示词(首帧生图):一段话 + 结尾 [视觉风格: …] 块" },
    cast: { type: "string", description: "出场角色 / 背景场景 小节(固定格式,资产 @规范名)" },
    segments: { type: "string", description: "分段描述:N-M秒 + 画面/禁止/约束/站位与朝向/运镜/音效" },
  },
}

type RawCompose = { imagePrompt: string; cast: string; segments: string }

export async function composeShotPrompts(input: {
  shot: Shot
  assets: ScriptAsset[]
  model?: string
  skills?: string[] // compose 步技巧正文(已由路由把 id 换成 body)
  instruction?: string
}): Promise<{ imagePrompt: string; videoPrompt: string }> {
  // 喂给模型的镜头/资产:剔除与创作无关的字段(旧提示词、图 URL)
  const shot = {
    duration: input.shot.duration,
    scene: input.shot.scene,
    shotSize: input.shot.shotSize,
    mood: input.shot.mood,
    dialogue: input.shot.dialogue,
    sfx: input.shot.sfx,
    camera: input.shot.camera,
  }
  const assets = input.assets.map((a) => ({ kind: a.kind, name: a.name, description: a.description }))

  const result = await generateText({
    model: getAgentModel(input.model),
    system: appendSkills(COMPOSE_SYSTEM, input.skills),
    prompt: composeUser({
      shot: JSON.stringify(shot, null, 2),
      assets: JSON.stringify(assets, null, 2),
      instruction: input.instruction,
    }),
    output: Output.object({ schema: jsonSchema<RawCompose>(COMPOSE_SCHEMA) }),
  })

  const o = result.output
  const videoPrompt = [
    o.cast.trim(),
    "---",
    `参考图使用规则:\n${REF_RULES}`,
    "---",
    `当前分镜的分段描述:\n${o.segments.trim()}`,
  ].join("\n\n")
  return { imagePrompt: o.imagePrompt.trim(), videoPrompt }
}
