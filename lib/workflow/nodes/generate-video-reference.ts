import { resolveModelId, videoModelOptions, videoRefSyntax, videoDurationRange } from "@/lib/ai/model-registry"
import type { WorkflowNodeDefinition } from "../node-spec"

/// 参考图生视频:用参考图(指导主体/风格)+ 可选参考视频/背景音乐生成片段。
/// 参考图允许多张,故吃 image[] 数组端口(上游用「图片聚合」节点收多张为一);
/// 参考视频/音频同理走 video[]/audio[]。模型下拉仅 ref 子类。无 AI 时返回占位引用。
export const generateVideoReferenceNode: WorkflowNodeDefinition = {
  type: "generate_video_reference",
  category: "functional",
  label: "参考图生视频",
  description:
    "用参考图(指导主体/风格,可多张)加可选的参考视频/背景音乐生成片段,输出成片与封面。参考图经「图片聚合」节点收成数组后接入;时长可在本节点设定,也可由上游经 duration 输入覆盖。",
  inputs: [
    { name: "prompt", type: "text", required: true },
    // 可选:上游算出的总时长,连上就覆盖节点配置里的时长
    { name: "duration", type: "text" },
    // 参考图(多张):经「图片聚合」节点收成 image[] 后接入
    { name: "images", type: "image[]" },
    // 可选:参考视频 / 背景音乐(经对应聚合节点收成数组)
    { name: "videos", type: "video[]" },
    { name: "audios", type: "audio[]" },
  ],
  outputs: [
    { name: "video", type: "video" },
    { name: "cover", type: "image" },
  ],
  configFields: [
    {
      // 规范模型 ID(仅 ref 子类),执行时经注册表解析为供应商模型
      name: "model",
      label: "视频模型",
      kind: "select",
      default: "seedance-ref",
      options: videoModelOptions("ref"),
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
    // 是否让模型生成同步音频(音效 / 配乐);也可从 audios 输入接背景音乐
    { name: "generateAudio", label: "生成音频(音效/配乐)", kind: "boolean", default: true },
    // Seedance 约束:4-15 秒;连了 duration 输入则以上游为准
    { name: "duration", label: "时长(秒·可被上游覆盖)", kind: "number", default: 5, min: 4, max: 15, step: 1 },
    // 生成任务轮询超时(秒);视频较慢,默认放宽到 600
    { name: "timeout", label: "生成超时(秒)", kind: "number", default: 600, min: 60, max: 1800, step: 30 },
  ],

  async execute(context) {
    // 从数组端口取「URL + 提示词名称」;序号(@图片N/@音频N)= 过滤后数组里的位置,
    // 与实际下发的 image_urls/audio_urls 严格同序——映射行由此机械生成。
    const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
    const entriesOf = (values: unknown[]) =>
      values
        .map((v) => {
          if (!v || typeof v !== "object") return null
          const { url, label } = v as { url?: unknown; label?: unknown }
          if (typeof url !== "string" || !/^https?:\/\//.test(url)) return null
          return {
            url,
            label: typeof label === "string" && label.trim() ? label.trim() : null,
            // 原始对象留作 cover 等透传(带 assetId 等溯源字段)
            source: v as Record<string, unknown>,
          }
        })
        .filter((e): e is { url: string; label: string | null; source: Record<string, unknown> } => e !== null)

    const images = asArray(context.inputs.images)
    const imageEntries = entriesOf(images)
    const videoEntries = entriesOf(asArray(context.inputs.videos))
    const audioEntries = entriesOf(asArray(context.inputs.audios))
    const imageUrls = imageEntries.map((e) => e.url)
    const videoUrls = videoEntries.map((e) => e.url)
    const audioUrls = audioEntries.map((e) => e.url)

    // 引用语法随模型:素材按上传顺序编号,模型听不懂裸角色名——带 label 的素材自动生成映射行拼在最前。
    // Seedance:@图片N/@视频N/@音频N;Kling O3:<<image_N>>/<<video_N>>/<<audio_N>>。上游只用名字写戏即可。
    const canonicalModel =
      typeof context.config.model === "string" && context.config.model ? context.config.model : "seedance-ref"
    const refToken = (kind: "image" | "video" | "audio", n: number) =>
      videoRefSyntax(canonicalModel) === "kling"
        ? `<<<${kind}_${n}>>>` // Kling O3:三尖括号(文档示例 <<<image_1>>> / <<<video_1>>>)
        : `@${kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}${n}`
    // 同类素材间用「,」,图/视频/音频组间用「;」。
    const mappingGroup = (entries: { label: string | null }[], kind: "image" | "video" | "audio") =>
      entries
        .map((e, i) => (e.label ? `${e.label}=${refToken(kind, i + 1)}` : null))
        .filter((m): m is string => m !== null)
        .join(",")
    const mappings = [
      mappingGroup(imageEntries, "image"),
      mappingGroup(videoEntries, "video"),
      mappingGroup(audioEntries, "audio"),
    ].filter(Boolean)
    const withMapping = (prompt: string) =>
      mappings.length > 0 ? `参考素材映射:${mappings.join(";")}。\n${prompt}` : prompt

    // cover 与实际下发的参考保持一致:取过滤后列表的第一项(原始对象,含溯源字段)
    const cover = imageEntries[0]?.source ?? images[0] ?? { url: "/project-covers/cyber-commute.png", stub: true }

    if (!context.ai) {
      return {
        video: {
          url: "stub://video/reference.mp4",
          durationSec: Number(context.config.duration ?? 5),
          stub: true,
        },
        cover,
      }
    }

    if (imageUrls.length === 0) {
      throw new Error("参考图生视频节点缺少参考图输入(需至少一张可公网访问的参考图)")
    }
    // Seedance 参考素材硬上限(供应商约束,前置拦下,别等到供应商报晦涩错误):
    // 图片 ≤9,视频 ≤3,音频 ≤3(音频还有合计 ≤15s 的时长约束,时长无法静态得知,由供应商把关)
    if (imageUrls.length > 9) {
      throw new Error(`参考图最多 9 张,当前 ${imageUrls.length} 张(Seedance 供应商硬限制)`)
    }
    if (videoUrls.length > 3) {
      throw new Error(`参考视频最多 3 段,当前 ${videoUrls.length} 段(Seedance 供应商硬限制)`)
    }
    if (audioUrls.length > 3) {
      throw new Error(`参考音频最多 3 段,当前 ${audioUrls.length} 段(且合计不超过 15 秒;Seedance 供应商硬限制)`)
    }
    const prompt = context.inputs.prompt
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new Error("参考图生视频节点缺少提示词输入(prompt 为空,应由上游节点给入)")
    }

    // 规范 ID → 当前供应商的真实模型 ID(canonicalModel 已在上方按同一规则求得:
    // 缺配置回落本节点子类默认 ref,而非能力级默认第一条=i2v,否则会静默调成图生视频模型)。
    const model = resolveModelId("video", canonicalModel)
    // 时长优先级:上游 duration 输入 > 节点配置 > 默认
    const durationInput = (() => {
      const v = context.inputs.duration
      const n = typeof v === "string" ? Number(v.trim()) : typeof v === "number" ? v : NaN
      return Number.isFinite(n) ? n : undefined
    })()
    const rawDuration = durationInput ?? Number(context.config.duration ?? 5)
    // 时长约束按模型钳制(供应商硬限制):Seedance 4-15,Kling O3 3-10
    const [durMin, durMax] = videoDurationRange(canonicalModel)
    const duration = Math.min(durMax, Math.max(durMin, Number.isFinite(rawDuration) ? rawDuration : durMin))
    const resolution =
      typeof context.config.resolution === "string" ? context.config.resolution : "1080p"
    const aspectRatio =
      typeof context.config.aspectRatio === "string" ? context.config.aspectRatio : "adaptive"

    const taskId = await context.ai.createVideoTask({
      prompt: withMapping(prompt.trim()),
      imageUrls,
      model,
      durationSec: duration,
      quality: resolution,
      aspectRatio,
      ...(videoUrls.length > 0 ? { videoUrls } : {}),
      ...(audioUrls.length > 0 ? { audioUrls } : {}),
      generateAudio: context.config.generateAudio !== false,
    })
    // 视频生成比图片慢,轮询超时可在节点上配置(默认 600s)
    const timeoutSec = Number(context.config.timeout)
    const timeoutMs = (Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec : 600) * 1000
    const [url] = await context.ai.pollTask(taskId, { timeoutMs })
    return {
      video: { url, durationSec: duration, model },
      cover,
    }
  },
}
