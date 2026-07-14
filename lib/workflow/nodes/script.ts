import { modelOptions, resolveModelId } from "@/lib/ai/model-registry"
import type { NodeRuntimeContext, WorkflowNodeDefinition } from "../node-spec"

const STYLE_LABEL: Record<string, string> = {
  narration: "旁白",
  dialogue: "对话",
  commentary: "解说",
}

function specOf(context: NodeRuntimeContext) {
  const spec = context.inputs.spec
  return spec && typeof spec === "object"
    ? (spec as { topic?: string; angle?: string; characters?: unknown })
    : {}
}

/// 文案:spec(主题/角度/角色)+ 风格 → LLM 口播文案;无 AI 时返回演示文案
export const scriptNode: WorkflowNodeDefinition = {
  type: "script",
  category: "functional",
  label: "文案",
  description: "根据灵感的主题与角度撰写本集文案,支持旁白、对话、解说等风格。",
  inputs: [{ name: "spec", type: "structured" }],
  outputs: [{ name: "text", type: "text" }],
  configFields: [
    {
      name: "style",
      label: "文案风格",
      kind: "select",
      default: "narration",
      options: [
        { value: "narration", label: "旁白" },
        { value: "dialogue", label: "对话" },
        { value: "commentary", label: "解说" },
      ],
    },
    {
      // 存规范模型 ID,执行时经模型注册表解析成当前供应商的真实 ID
      name: "model",
      label: "语言模型",
      kind: "select",
      default: "gpt-5.1",
      options: modelOptions("chat"),
    },
    {
      // 默认 1 = 各模型通用安全值;部分新模型(如 gpt-5.1-chat)只接受 1
      name: "temperature",
      label: "温度",
      kind: "number",
      default: 1,
      min: 0,
      max: 2,
      step: 0.1,
    },
  ],

  async execute(context) {
    const spec = specOf(context)
    const style = STYLE_LABEL[String(context.config.style)] ?? "旁白"

    if (!context.ai) {
      const topic = spec.topic ?? "未命名主题"
      return {
        text: `【${topic}】(${style} · 演示文案)那一天的风比往常更急。没有人想到,接下来发生的事会被讲述一千年……`,
      }
    }

    const lines = [
      `主题:${spec.topic ?? "未命名主题"}`,
      spec.angle ? `切入角度:${spec.angle}` : null,
      spec.characters ? `涉及角色:${JSON.stringify(spec.characters)}` : null,
      `文案风格:${style}`,
    ].filter(Boolean)

    // 规范 ID → 当前供应商的真实模型 ID(未知/为空回落默认模型)
    const model = resolveModelId("chat", context.config.model)
    // 温度为 1(通用默认)时不传,兼容只接受默认值的模型;用户显式调了才透传
    const temperature =
      typeof context.config.temperature === "number" && context.config.temperature !== 1
        ? context.config.temperature
        : undefined

    const text = await context.ai.chatComplete({
      messages: [
        {
          role: "system",
          content:
            "你是短视频文案写手。为一集竖屏短视频写口播文案,80-150 字,开头 3 秒必须抓住注意力,只输出文案正文,不要任何解释或标题。",
        },
        { role: "user", content: lines.join("\n") },
      ],
      model,
      temperature,
    })
    return { text }
  },
}
