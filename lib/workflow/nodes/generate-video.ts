import { modelOptions, resolveModelId } from "@/lib/ai/model-registry"
import type { WorkflowNodeDefinition } from "../node-spec"

/// 生视频:上游图片为首帧 → Seedance 图生视频;封面直接透传输入图;无 AI 时返回占位引用
export const generateVideoNode: WorkflowNodeDefinition = {
  type: "generate_video",
  category: "functional",
  label: "生视频",
  description: "以图片为首帧生成动态视频片段,同时输出成片与封面帧。",
  inputs: [{ name: "image", type: "image" }],
  // 多类型多输出示例:成片 + 首帧封面
  outputs: [
    { name: "video", type: "video" },
    { name: "cover", type: "image" },
  ],
  configFields: [
    {
      // 存规范模型 ID(seedance-mini / seedance-fast),执行时经注册表解析
      name: "model",
      label: "视频模型",
      kind: "select",
      default: "seedance-mini",
      options: modelOptions("video"),
    },
    {
      name: "motionPrompt",
      label: "运镜描述",
      kind: "textarea",
      placeholder: "画面如何动起来?留空用默认运镜(镜头缓慢推进)",
    },
    // Seedance 约束:4-15 秒
    { name: "duration", label: "时长(秒)", kind: "number", default: 5, min: 4, max: 15, step: 1 },
    // 生成任务轮询超时(秒);视频较慢,默认放宽到 300
    { name: "timeout", label: "生成超时(秒)", kind: "number", default: 300, min: 60, max: 1200, step: 30 },
  ],

  async execute(context) {
    if (!context.ai) {
      return {
        video: {
          url: "stub://video/main.mp4",
          durationSec: Number(context.config.duration ?? 5),
          stub: true,
        },
        cover: { url: "/project-covers/cyber-commute.png", stub: true },
      }
    }

    const image = context.inputs.image
    const imageUrl =
      image && typeof image === "object" ? (image as { url?: unknown }).url : undefined
    if (typeof imageUrl !== "string" || !/^https?:\/\//.test(imageUrl)) {
      throw new Error("生视频节点缺少图片输入(需要可公网访问的图片 URL)")
    }

    // 规范 ID → 当前供应商的真实模型 ID
    const model = resolveModelId("video", context.config.model)
    // Seedance 约束 4-15 秒(供应商硬限制,钳一下防手输越界)
    const rawDuration = Number(context.config.duration ?? 5)
    const duration = Math.min(15, Math.max(4, Number.isFinite(rawDuration) ? rawDuration : 5))
    const motion =
      typeof context.config.motionPrompt === "string" && context.config.motionPrompt.trim()
        ? context.config.motionPrompt.trim()
        : "画面自然生动地运动起来,镜头缓慢推进,保持主体稳定"

    const taskId = await context.ai.createVideoTask({
      prompt: motion,
      imageUrls: [imageUrl],
      model,
      durationSec: duration,
      aspectRatio: "adaptive", // 跟随输入图比例
    })
    // 视频生成比图片慢,轮询超时可在节点上配置(默认 300s)
    const timeoutSec = Number(context.config.timeout)
    const timeoutMs = (Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec : 300) * 1000
    const [url] = await context.ai.pollTask(taskId, { timeoutMs })
    return {
      video: { url, durationSec: duration, model },
      cover: image,
    }
  },
}
