// 真执行器(D2):本轮接文案(chat 同步)与生图(异步任务轮询)两个样板。
// 视频/TTS 走同一套任务管理,后续机械复制。
// 只依赖 AiGateway 能力接口——换供应商 = 换一个接口实现,这里零改动。

import type { AiGateway } from "@/lib/ai/gateway"
import { effectiveOptions, getNodeType } from "../node-catalog"
import type { ExecutionContext, NodeExecutor } from "./executors"

/// 对着目录校验 select 类配置:图里可能存着历史版本的值,非法就丢弃(回落 API 默认)
function sanitizeSelect(
  nodeType: string,
  fieldName: string,
  value: unknown,
  config: Record<string, unknown>,
): string | undefined {
  if (typeof value !== "string" || !value) return undefined
  const field = getNodeType(nodeType)?.configFields?.find((f) => f.name === fieldName)
  if (!field) return undefined
  const valid = effectiveOptions(field, config).map((o) => o.value)
  return valid.includes(value) ? value : undefined
}

const STYLE_LABEL: Record<string, string> = {
  narration: "旁白",
  dialogue: "对话",
  commentary: "解说",
}

function specOf(context: ExecutionContext) {
  const spec = context.inputs.spec
  return spec && typeof spec === "object"
    ? (spec as { topic?: string; angle?: string; characters?: unknown })
    : {}
}

export function createRealExecutors(
  client: AiGateway,
): Partial<Record<string, NodeExecutor>> {
  return {
    /// 文案:spec(主题/角度/角色)+ 风格 → chat completions
    async script(context) {
      const spec = specOf(context)
      const style = STYLE_LABEL[String(context.config.style)] ?? "旁白"
      const lines = [
        `主题:${spec.topic ?? "未命名主题"}`,
        spec.angle ? `切入角度:${spec.angle}` : null,
        spec.characters ? `涉及角色:${JSON.stringify(spec.characters)}` : null,
        `文案风格:${style}`,
      ].filter(Boolean)

      // 节点配置优先:模型留空回落客户端默认(env EVOLINK_CHAT_MODEL → gpt-5.1-chat)
      const model =
        typeof context.config.model === "string" && context.config.model.trim()
          ? context.config.model.trim()
          : undefined
      // 温度为 1(通用默认)时不传,兼容只接受默认值的模型;用户显式调了才透传
      const temperature =
        typeof context.config.temperature === "number" &&
        context.config.temperature !== 1
          ? context.config.temperature
          : undefined

      const text = await client.chatComplete({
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

    /// 生图:上游文案作画面描述 → gpt-image-2 任务 → 轮询取结果 URL
    async generate_image(context) {
      const prompt = context.inputs.prompt
      if (typeof prompt !== "string" || prompt.trim().length === 0) {
        throw new Error("生图节点缺少画面描述(prompt 输入为空)")
      }

      const model =
        typeof context.config.model === "string" && context.config.model
          ? context.config.model
          : "gpt-image-2"
      // 图里的配置可能是历史版本(如旧默认 quality:"standard"),对着目录校验,非法回落 API 默认
      const size = sanitizeSelect("generate_image", "size", context.config.size, context.config)
      const quality = sanitizeSelect(
        "generate_image",
        "quality",
        context.config.quality,
        context.config,
      )

      const taskId = await client.createImageTask({ prompt, model, size, quality })
      const [url] = await client.pollTask(taskId)
      return {
        image: { url, size, model },
      }
    },
  }
}
