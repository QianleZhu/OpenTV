import { resolveModelId, videoModelOptions } from "@/lib/ai/model-registry"
import type { WorkflowNodeDefinition } from "../node-spec"

/// 首尾帧图片生视频:把「提示词 + 首帧(可选尾帧)」交给图生视频模型出片。
/// image_urls 按位置=帧:1 张=首帧,2 张=首帧+尾帧。模型下拉仅 i2v 子类。
/// 与「参考图生视频」拆开,各管各的模型、端口清晰。无 AI 时返回占位引用。
export const generateVideoFramesNode: WorkflowNodeDefinition = {
  type: "generate_video_frames",
  category: "functional",
  label: "首尾帧图片生视频",
  description:
    "把提示词与首帧(可选尾帧)交给图生视频模型生成片段,输出成片与首帧封面。图片按位置定义帧(1 张=首帧,2 张=首帧+尾帧);时长可在本节点设定,也可由上游(镜头时间线)经 duration 输入覆盖。",
  inputs: [
    { name: "prompt", type: "text", required: true },
    // 可选:上游(如导演 Agent 的镜头时间线)算出的总时长,连上就覆盖节点配置里的时长
    { name: "duration", type: "text" },
    { name: "image", type: "image", required: true },
    // 可选尾帧:连上则 image_urls = [首帧, 尾帧]
    { name: "image2", type: "image" },
  ],
  outputs: [
    { name: "video", type: "video" },
    { name: "cover", type: "image" },
  ],
  configFields: [
    {
      // 规范模型 ID(仅 i2v 子类),执行时经注册表解析为供应商模型
      name: "model",
      label: "视频模型",
      kind: "select",
      default: "seedance-i2v",
      options: videoModelOptions("i2v"),
    },
    {
      name: "resolution",
      label: "分辨率",
      kind: "select",
      default: "1080p",
      options: [
        { value: "1080p", label: "1080p" },
        { value: "720p", label: "720p" },
        { value: "480p", label: "480p" },
        { value: "4k", label: "4K" },
      ],
    },
    {
      name: "aspectRatio",
      label: "画幅",
      kind: "select",
      default: "adaptive",
      options: [
        { value: "adaptive", label: "跟随首图" },
        { value: "9:16", label: "9:16 竖屏" },
        { value: "16:9", label: "16:9 横屏" },
        { value: "1:1", label: "1:1 方形" },
      ],
    },
    // 是否让模型生成同步音频(音效 / 配乐)
    { name: "generateAudio", label: "生成音频(音效/配乐)", kind: "boolean", default: true },
    // Seedance 约束:4-15 秒;连了 duration 输入则以上游为准
    { name: "duration", label: "时长(秒·可被上游覆盖)", kind: "number", default: 5, min: 4, max: 15, step: 1 },
    // 生成任务轮询超时(秒);视频较慢,默认放宽到 600
    { name: "timeout", label: "生成超时(秒)", kind: "number", default: 600, min: 60, max: 1800, step: 30 },
  ],

  async execute(context) {
    // 收集图片输入(取各自的公网 URL):image=首帧,image2=尾帧
    const toUrl = (v: unknown) => {
      const url = v && typeof v === "object" ? (v as { url?: unknown }).url : undefined
      return typeof url === "string" && /^https?:\/\//.test(url) ? url : undefined
    }
    const headUrl = toUrl(context.inputs.image)
    const tailUrl = toUrl(context.inputs.image2)
    // image_urls 按位置=帧:首帧必须来自 image 端口——只连尾帧若放行,尾帧会被当首帧
    const imageUrls = headUrl ? [headUrl, ...(tailUrl ? [tailUrl] : [])] : []

    if (!context.ai) {
      return {
        video: {
          url: "stub://video/main.mp4",
          durationSec: Number(context.config.duration ?? 5),
          stub: true,
        },
        cover: context.inputs.image ?? { url: "/project-covers/cyber-commute.png", stub: true },
      }
    }

    if (!headUrl) {
      throw new Error(
        "首尾帧生视频节点缺少首帧图片输入(image 端口必须连接,且为可公网访问的 URL;只连尾帧不行)",
      )
    }
    const prompt = context.inputs.prompt
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new Error("首尾帧生视频节点缺少提示词输入(prompt 为空,应由上游节点给入)")
    }

    // 规范 ID → 当前供应商的真实模型 ID。缺配置时回落到本节点子类默认(i2v)。
    const canonicalModel =
      typeof context.config.model === "string" && context.config.model
        ? context.config.model
        : "seedance-i2v"
    const model = resolveModelId("video", canonicalModel)
    // 时长优先级:上游 duration 输入 > 节点配置 > 默认
    const durationInput = (() => {
      const v = context.inputs.duration
      const n = typeof v === "string" ? Number(v.trim()) : typeof v === "number" ? v : NaN
      return Number.isFinite(n) ? n : undefined
    })()
    const rawDuration = durationInput ?? Number(context.config.duration ?? 5)
    // Seedance 约束 4-15 秒(供应商硬限制,钳一下防越界)
    const duration = Math.min(15, Math.max(4, Number.isFinite(rawDuration) ? rawDuration : 5))
    const resolution =
      typeof context.config.resolution === "string" ? context.config.resolution : "1080p"
    const aspectRatio =
      typeof context.config.aspectRatio === "string" ? context.config.aspectRatio : "adaptive"

    const taskId = await context.ai.createVideoTask({
      prompt: prompt.trim(),
      imageUrls,
      model,
      durationSec: duration,
      quality: resolution,
      aspectRatio,
      generateAudio: context.config.generateAudio !== false,
    })
    // 视频生成比图片慢,轮询超时可在节点上配置(默认 600s)
    const timeoutSec = Number(context.config.timeout)
    const timeoutMs = (Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec : 600) * 1000
    const [url] = await context.ai.pollTask(taskId, { timeoutMs })
    return {
      video: { url, durationSec: duration, model },
      cover: context.inputs.image,
    }
  },
}
