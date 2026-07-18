import { resolveVoiceId, voiceOptions } from "@/lib/ai/voice-registry"
import type { WorkflowNodeDefinition } from "../node-spec"

/// 配音:上游文案 → doubao-seed-audio。音色存规范 ID(音色注册表),执行时解析成供应商音色——
/// 一个角色绑定一个音色即得声音一致性。无 AI 时返回占位音频。
export const ttsNode: WorkflowNodeDefinition = {
  type: "tts",
  category: "functional",
  label: "配音",
  description: "把文案转成配音音频,可选音色与语速。音色来自音色注册表(角色音的锚)。",
  inputs: [{ name: "text", type: "text", required: true }],
  outputs: [{ name: "audio", type: "audio" }],
  configFields: [
    {
      // 规范音色 ID(音色注册表),执行时解析为供应商真实音色
      name: "voice",
      label: "音色",
      kind: "select",
      default: voiceOptions()[0]?.value,
      options: voiceOptions(),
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
          voice: context.config.voice ?? voiceOptions()[0]?.value,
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

    const voice = resolveVoiceId(context.config.voice)
    const taskId = await context.ai.createSpeechTask({
      // 供应商上限 1500 字符,留余量
      prompt: text.slice(0, 1400),
      voice,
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
