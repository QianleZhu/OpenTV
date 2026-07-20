import type { WorkflowNodeDefinition } from "../node-spec"
import { compileFilmPrompt } from "@/lib/content/film-prompt"

/// 微电影 TYPE 专用:把整份微电影内容(共享风格 + 第 groupIndex 个分镜组的逐镜脚本 + 衔接 +
/// 声音 + 负面)确定性地编译成一条 Seedance 提示词 + 时长。零 agent——这就是「videoPrompt 由
/// 结构化字段自动整合、不再手填」的落点。content 输入接 content_input(整份内容,selectorPath 留空)。
export const compileFilmPromptNode: WorkflowNodeDefinition = {
  type: "compile_film_prompt",
  category: "functional",
  label: "编译微电影提示词",
  description:
    "微电影专用:把整份内容(共享风格 + 指定分镜组的逐镜脚本/衔接/声音/负面)机械拼成一条 Seedance 定稿提示词并输出时长。content 接 content_input(整份内容),groupIndex 选第几个分镜组。",
  inputs: [{ name: "content", type: "structured", required: true }],
  outputs: [
    { name: "prompt", type: "text" },
    { name: "duration", type: "text" },
  ],
  configFields: [
    {
      name: "groupIndex",
      label: "分镜组序号(从 0 起)",
      kind: "number",
      default: 0,
      min: 0,
      step: 1,
    },
  ],

  async execute({ inputs, config }) {
    const content = inputs.content
    if (content === undefined || content === null) {
      throw new Error("编译微电影提示词节点缺少内容输入(content)")
    }
    const raw = Number(config.groupIndex)
    const groupIndex = Number.isInteger(raw) && raw >= 0 ? raw : 0
    const { prompt, durationSec } = compileFilmPrompt(content, groupIndex)
    if (!prompt.trim()) {
      throw new Error(
        `第 ${groupIndex + 1} 个分镜组编译出空提示词(检查该组 shots[] 与共享风格字段是否已填)`,
      )
    }
    return { prompt, duration: String(durationSec) }
  },
}
