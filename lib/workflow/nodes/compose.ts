import type { WorkflowNodeDefinition } from "../node-spec"

/// 剪辑合成(Remotion):把 N 段分镜组视频拼接 + 叠加黑金字幕 + 三层混音(每段特效音 + 逐段配音 + BGM),
/// 渲染为最终成片。这是"剪辑师"这一层——确定性代码化剪辑,替代旧的占位桩。
/// 重依赖(@remotion/renderer/bundler)在 execute 里 lazy-import,保持 node-catalog 客户端安全。
export const composeNode: WorkflowNodeDefinition = {
  type: "compose",
  category: "functional",
  label: "剪辑合成",
  description:
    "把多段视频拼接为成片:按顺序拼接 + 逐段叠加黑金字幕 + 三层混音(视频自带特效音 + 逐段配音 + 背景音乐)。视频/配音经聚合节点收成数组接入;字幕文案从内容切片(分镜组)读取。",
  inputs: [
    // 顺序拼接的片段(经「视频聚合」收成数组);每个元素带 url 与 durationSec
    { name: "videos", type: "video[]", required: true },
    // 逐段配音(经「音频聚合」收成数组,与 videos 同序);可选
    { name: "audios", type: "audio[]" },
    // 字幕来源:分镜组切片(结构化数组),按 captionField 逐段取文案;可选
    { name: "captions", type: "structured" },
  ],
  outputs: [{ name: "video", type: "video" }],
  configFields: [
    { name: "bgmUrl", label: "背景音乐 URL", kind: "text", placeholder: "公开可访问的音频 URL(留空则无 BGM)" },
    { name: "bgmVolume", label: "BGM 音量", kind: "number", default: 0.25, min: 0, max: 1, step: 0.05 },
    { name: "videoVolume", label: "片段原声(特效音)音量", kind: "number", default: 0.8, min: 0, max: 1, step: 0.05 },
    { name: "voiceVolume", label: "配音音量", kind: "number", default: 1, min: 0, max: 1, step: 0.05 },
    {
      name: "subtitleTemplate",
      label: "字幕模板",
      kind: "select",
      default: "lowerThird",
      options: [
        { value: "lowerThird", label: "下三导" },
        { value: "centerTitle", label: "居中大字卡" },
        { value: "statCard", label: "角标数据卡" },
        { value: "sideLabel", label: "竖排侧标" },
      ],
    },
    {
      name: "subtitlePosition",
      label: "字幕位置",
      kind: "select",
      default: "bottom-left",
      options: [
        { value: "bottom-left", label: "左下" },
        { value: "bottom-center", label: "中下" },
        { value: "bottom-right", label: "右下" },
        { value: "center", label: "居中" },
        { value: "top-left", label: "左上" },
        { value: "top-right", label: "右上" },
      ],
    },
    { name: "captionField", label: "字幕字段名", kind: "text", default: "口播字幕" },
    { name: "accentColor", label: "强调色", kind: "text", default: "#C9A24B" },
    { name: "fps", label: "帧率", kind: "number", default: 30, min: 24, max: 60, step: 1 },
    { name: "width", label: "宽", kind: "number", default: 1920, min: 480, max: 3840, step: 2 },
    { name: "height", label: "高", kind: "number", default: 1080, min: 480, max: 3840, step: 2 },
    { name: "transitionFrames", label: "片段淡入帧", kind: "number", default: 10, min: 0, max: 30, step: 1 },
  ],

  async execute(context) {
    const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
    const urlOf = (v: unknown): string | undefined => {
      if (!v || typeof v !== "object") return undefined
      const u = (v as { url?: unknown }).url
      return typeof u === "string" && /^https?:\/\//.test(u) ? u : undefined
    }
    const numOf = (v: unknown, dflt: number): number => {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
      return Number.isFinite(n) ? n : dflt
    }

    const videos = asArray(context.inputs.videos)
    const audios = asArray(context.inputs.audios)
    const captions = asArray(context.inputs.captions)
    if (videos.length === 0) throw new Error("剪辑合成缺少视频输入(需至少一段,经视频聚合接入)")

    const fps = Math.round(numOf(context.config.fps, 30))
    const width = Math.round(numOf(context.config.width, 1920))
    const height = Math.round(numOf(context.config.height, 1080))
    const videoVolume = numOf(context.config.videoVolume, 0.8)
    const voiceVolume = numOf(context.config.voiceVolume, 1)
    const bgmVolume = numOf(context.config.bgmVolume, 0.25)
    const transitionFrames = Math.round(numOf(context.config.transitionFrames, 10))
    const captionField = typeof context.config.captionField === "string" && context.config.captionField ? context.config.captionField : "口播字幕"
    const template = typeof context.config.subtitleTemplate === "string" ? context.config.subtitleTemplate : "lowerThird"
    const position = typeof context.config.subtitlePosition === "string" ? context.config.subtitlePosition : "bottom-left"
    const accentColor = typeof context.config.accentColor === "string" && context.config.accentColor ? context.config.accentColor : "#C9A24B"
    const bgmUrl = typeof context.config.bgmUrl === "string" && /^https?:\/\//.test(context.config.bgmUrl) ? context.config.bgmUrl : undefined

    // 片段 → clips(保留原声特效音 + 逐段配音);同时累计时间轴用于字幕定位
    const clips: {
      videoSrc: string
      durationInFrames: number
      audioSrc?: string
      audioVolume: number
      videoVolume: number
    }[] = []
    const overlays: {
      template: string
      primary: string
      position: string
      fromFrame: number
      durationInFrames: number
    }[] = []

    let cursor = 0
    for (let i = 0; i < videos.length; i++) {
      const vurl = urlOf(videos[i])
      if (!vurl) continue
      const durSec = numOf((videos[i] as { durationSec?: unknown }).durationSec, 5)
      const df = Math.max(1, Math.round(durSec * fps))
      clips.push({
        videoSrc: vurl,
        durationInFrames: df,
        audioSrc: urlOf(audios[i]),
        audioVolume: voiceVolume,
        videoVolume,
      })

      // 字幕:取本组切片的 captionField 文案,贴在本段时间窗内(首尾各留 8 帧)
      const group = captions[i]
      const text =
        group && typeof group === "object"
          ? (group as Record<string, unknown>)[captionField]
          : undefined
      if (typeof text === "string" && text.trim()) {
        overlays.push({
          template,
          primary: text.trim(),
          position,
          fromFrame: cursor + 8,
          durationInFrames: Math.max(1, df - 16),
        })
      }
      cursor += df
    }

    if (clips.length === 0) throw new Error("剪辑合成:视频输入均无有效 url")

    const props = {
      width,
      height,
      fps,
      clips,
      overlays,
      transitionFrames,
      accentColor,
      ...(bgmUrl ? { music: { src: bgmUrl, volume: bgmVolume } } : {}),
    }

    // 渲染能力由引擎注入(节点不 import 渲染实现,否则会把 node 内置/Remotion 依赖拖进客户端图)
    if (!context.renderVideo) {
      throw new Error("剪辑合成:渲染能力未注入(renderVideo);请经工作流引擎运行")
    }
    const result = await context.renderVideo({
      projectId: context.projectId ?? "compose",
      input: props,
    })

    // renderPromoVideo 已传 OSS 并返回自家 URL;persist-artifacts 见同域会跳过重复转存
    return { video: { url: result.url, durationSec: result.durationSec, storageKey: result.storageKey } }
  },
}
