import type { WorkflowNodeDefinition } from "../node-spec"

/// 配音:上游文案 → doubao-seed-audio(内置默认音色);无 AI 时返回占位音频
export const ttsNode: WorkflowNodeDefinition = {
  type: "tts",
  category: "functional",
  label: "配音",
  description: "把文案转成配音音频,可选音色与语速。",
  inputs: [{ name: "text", type: "text" }],
  outputs: [{ name: "audio", type: "audio" }],
  configFields: [
    {
      // 音色选择接入供应商音色列表后启用;真实执行目前用内置默认音色
      name: "voice",
      label: "音色",
      kind: "select",
      default: "female",
      options: [
        { value: "female", label: "女声" },
        { value: "male", label: "男声" },
      ],
    },
    { name: "speed", label: "语速", kind: "number", default: 1, min: 0.5, max: 2, step: 0.1 },
    // 生成任务轮询超时(秒)
    { name: "timeout", label: "生成超时(秒)", kind: "number", default: 180, min: 30, max: 900, step: 30 },
  ],

  async execute(context) {
    const text = context.inputs.text

    if (!context.ai) {
      const length = typeof text === "string" ? text.length : 0
      return {
        audio: {
          url: "stub://audio/narration.mp3",
          voice: context.config.voice ?? "female",
          speed: Number(context.config.speed ?? 1),
          durationSec: Math.max(2, Math.round(length / 5)),
          stub: true,
        },
      }
    }

    if (typeof text !== "string" || text.trim().length === 0) {
      throw new Error("配音节点缺少文案(text 输入为空)")
    }
    const speed = context.config.speed
    const speechRate =
      typeof speed === "number" && speed >= 0.5 && speed <= 2 ? speed : undefined

    const taskId = await context.ai.createSpeechTask({
      // 供应商上限 1500 字符,留余量
      prompt: text.slice(0, 1400),
      speechRate,
      format: "mp3",
    })
    const timeoutSec = Number(context.config.timeout)
    const timeoutMs = (Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec : 180) * 1000
    const [url] = await context.ai.pollTask(taskId, { timeoutMs })
    return {
      audio: { url, speed: speechRate ?? 1, model: "doubao-seed-audio-1-0" },
    }
  },
}
