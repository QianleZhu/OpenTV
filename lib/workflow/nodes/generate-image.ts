import { modelOptions, resolveModelId } from "@/lib/ai/model-registry"
import type { WorkflowNodeDefinition } from "../node-spec"

/// 生图:上游文案作画面描述 → 生图任务 → 轮询取结果;无 AI 时返回占位图
export const generateImageNode: WorkflowNodeDefinition = {
  type: "generate_image",
  category: "functional",
  label: "生图",
  description:
    "按文案或提示词生成画面,可选尺寸比例与质量档位;连上参考图(images)则做图生图(以参考图为基底/风格)。",
  inputs: [
    { name: "prompt", type: "text", required: true },
    // 图生图:参考图(可选,image[])——连上则以这些图为参考/编辑基底生成;
    // 单张参考图经「图片聚合(aggregate_image)」收成数组接入。
    { name: "images", type: "image[]" },
  ],
  outputs: [{ name: "image", type: "image" }],
  configFields: [
    {
      // 存规范模型 ID(gpt-image-2 / nano-banana-2 / seedream-4.5),执行时经注册表解析
      name: "model",
      label: "生图模型",
      kind: "select",
      default: "gpt-image-2",
      options: modelOptions("image"),
    },
    {
      // 三个模型都支持比例格式(像素格式仅部分模型支持),统一用比例
      name: "size",
      label: "画幅",
      kind: "select",
      default: "9:16",
      options: [
        { value: "9:16", label: "9:16 竖屏" },
        { value: "16:9", label: "16:9 横屏" },
        { value: "1:1", label: "1:1 方形" },
      ],
    },
    {
      // 质量档位随模型不同(GPT: low/medium/high;Gemini/Seedream: 分辨率级);
      // 约定每组第一项为切换模型时的默认值
      name: "quality",
      label: "质量",
      kind: "select",
      default: "medium",
      dependsOn: "model",
      optionsByValue: {
        // key 是规范模型 ID
        "gpt-image-2": [
          { value: "medium", label: "标准" },
          { value: "high", label: "高清" },
          { value: "low", label: "快速" },
        ],
        "nano-banana-2": [
          { value: "2K", label: "2K(默认)" },
          { value: "1K", label: "1K" },
          { value: "4K", label: "4K" },
          { value: "0.5K", label: "0.5K" },
        ],
        "seedream-4.5": [
          { value: "2K", label: "2K" },
          { value: "4K", label: "4K" },
        ],
      },
    },
    // 生成任务轮询超时(秒);高清/大图较慢时调大
    { name: "timeout", label: "生成超时(秒)", kind: "number", default: 180, min: 30, max: 900, step: 30 },
  ],

  async execute(context) {
    if (!context.ai) {
      return {
        image: {
          url: "/project-covers/deep-sea.png",
          size: context.config.size ?? "9:16",
          quality: context.config.quality ?? "medium",
          stub: true,
        },
      }
    }

    const prompt = context.inputs.prompt
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new Error("生图节点缺少画面描述(prompt 输入为空)")
    }

    // 规范 ID → 当前供应商的真实模型 ID
    const model = resolveModelId("image", context.config.model)
    const size = typeof context.config.size === "string" ? context.config.size : undefined
    const quality =
      typeof context.config.quality === "string" ? context.config.quality : undefined

    const timeoutSec = Number(context.config.timeout)
    const timeoutMs = (Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec : 180) * 1000

    // 图生图:从 images 输入取参考图 url(可选);连上则以这些图为参考/编辑基底
    const imagesInput = context.inputs.images
    const imageUrls = Array.isArray(imagesInput)
      ? imagesInput
          .map((it) => (it && typeof it === "object" ? (it as { url?: unknown }).url : undefined))
          .filter((u): u is string => typeof u === "string" && u.length > 0)
      : []

    const taskId = await context.ai.createImageTask({
      prompt,
      model,
      size,
      quality,
      ...(imageUrls.length > 0 ? { imageUrls } : {}),
    })
    const [url] = await context.ai.pollTask(taskId, { timeoutMs })
    return {
      image: { url, size, model },
    }
  },
}
