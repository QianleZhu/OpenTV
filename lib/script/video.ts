// 分镜视频生成:videoPrompt(@资产名→@imageN 锚定)+ 资产图作参考 → Seedance 参考图生视频 → 转存 OSS。
// duration 直接下发 shot.duration(4–15,schema 已锁);服务端专用。

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import {
  resolveVideoAspectRatio,
  resolveVideoProviderId,
  resolveVideoQuality,
  resolveVideoSelection,
  videoDurationRange,
  videoReferenceLimits,
} from "@/lib/ai/model-registry"
import { storageKeys } from "@/lib/storage/keys"
import { resolveLooks } from "./looks"
import { anchorPrompt, refUrls } from "./refs"
import type { ScriptAsset, Shot } from "./types"

/// 通用生视频参数(独立视频节点 / 分镜视频共用)
export type VideoGenParams = {
  prompt: string
  model?: string
  mode?: "t2v" | "ref"
  imageUrls?: string[]
  /// 参考视频(参考图生视频模型专属):运镜 / 动作 / 剪辑节奏的来源
  videoUrls?: string[]
  /// 参考音频(同上):背景音乐 / 节奏参考。提示词里用 @audioN 点名用途(见 refs.ts)
  audioUrls?: string[]
  durationSec?: number
  aspectRatio?: string // 16:9 / 9:16 / 1:1
  quality?: string // 480p / 720p / 1080p
  generateAudio?: boolean
}

/// 通用:调当前供应商生视频 → 转存 OSS,返回可长期访问的 URL。
/// onTask:任务创建成功即回调(拿 taskId 落库)—— 这样提交请求死了(热重载/断连)
/// 也能事后拿 ID 对账,任务不会变成没人认领的孤儿。
export async function generateVideo(
  projectId: string,
  params: VideoGenParams,
  onTask?: (taskId: string) => Promise<void>,
  existingTaskId?: string,
  artifactId?: string,
  onTempUrl?: (tempUrl: string) => Promise<void>,
  onBeforeSubmit?: () => Promise<void>,
): Promise<string> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("尚未配置 AI 服务密钥,请到「管理 → AI 服务」填写你的 API Key")
  const modelId = resolveVideoSelection(params.model, params.quality)
  const [minSec, maxSec] = videoDurationRange(modelId)
  const textOnly = params.mode === "t2v"
  const imageUrls = textOnly ? [] : (params.imageUrls ?? [])
  const videoUrls = textOnly ? [] : (params.videoUrls ?? [])
  const audioUrls = textOnly ? [] : (params.audioUrls ?? [])
  const limits = videoReferenceLimits(modelId)
  if (!textOnly && !imageUrls.length && !videoUrls.length && !(limits.audioOnly && audioUrls.length)) {
    throw new Error(limits.audioOnly ? "请添加参考图片、视频或音频" : "请添加参考图片或视频")
  }
  if (imageUrls.length > limits.images || videoUrls.length > limits.videos || audioUrls.length > limits.audio) {
    throw new Error(`所选模型最多支持 ${limits.images} 张参考图、${limits.videos} 段参考视频和 ${limits.audio} 段参考音频`)
  }

  // 服务端与画布共用模型约束，实际发送与画布配置使用同一分辨率和时长。
  let taskId = existingTaskId
  if (!taskId) {
    await onBeforeSubmit?.()
    taskId = await gateway.createVideoTask({
      prompt: params.prompt,
      imageUrls,
      model: resolveVideoProviderId(modelId, params.mode),
      videoUrls,
      audioUrls,
      durationSec: Math.min(maxSec, Math.max(minSec, Math.round(params.durationSec ?? 5))),
      aspectRatio: resolveVideoAspectRatio(modelId, params.aspectRatio),
      quality: resolveVideoQuality(modelId, params.quality),
      generateAudio: params.generateAudio ?? true,
    })
  }
  await onTask?.(taskId)
  // 生视频超时 30 分钟。带参考视频/参考音频时任务更慢,20 分钟会在排队高峰误杀已经在跑的任务
  const [url] = await gateway.pollTask(taskId, { timeoutMs: 1_800_000 })
  if (!url) throw new Error("生视频未返回结果")
  await onTempUrl?.(url)
  return persistVideo(projectId, url, artifactId)
}

/// 编译分镜中的资产引用（含角色造型绑定），再用选定的视频模型提交生成。
export async function generateShotVideo(
  projectId: string,
  input: {
    shot: Shot
    assets: ScriptAsset[]
    model?: string
    aspectRatio?: string
    quality?: string
    durationSec?: number
    generateAudio?: boolean
  },
  onTask?: (taskId: string) => Promise<void>,
): Promise<string> {
  const prompt = input.shot.videoPrompt?.trim()
  if (!prompt) throw new Error("该分镜还没有视频运动提示词,请先在阶段3 合成")

  // 先解析旧视频模型，确保提示词使用真正提交的模型的参考写法。
  const model = resolveVideoSelection(input.model, input.quality)
  const { refs, missing } = resolveLooks(input.shot, input.assets, prompt)
  if (missing.length) throw new Error(`缺少造型图 ${missing.join("、")}`)
  return generateVideo(
    projectId,
    {
      prompt: anchorPrompt(prompt, refs, model),
      imageUrls: refUrls(refs),
      model,
      durationSec: input.durationSec ?? input.shot.duration ?? 5,
      aspectRatio: input.aspectRatio,
      quality: input.quality,
      generateAudio: input.generateAudio,
    },
    onTask,
  )
}

/// 供应商临时 URL → 转存自己的 OSS(resolve 对账收结果时也要用,故导出)
export async function persistVideo(projectId: string, url: string, artifactId?: string): Promise<string> {
  if (!process.env.OSS_BUCKET) return url
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error("供应商素材读取失败")
    const contentType = res.headers.get("content-type") ?? "video/mp4"
    if (artifactId && !contentType.startsWith("video/") && !contentType.includes("octet-stream")) {
      throw new Error("供应商返回的不是视频内容")
    }
    const body = new Uint8Array(await res.arrayBuffer())
    if (artifactId && body.byteLength === 0) throw new Error("供应商返回空视频")
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const key = storageKeys.projectAsset(projectId, `shot-${artifactId ?? crypto.randomUUID()}.mp4`)
    // 等待 OSS 写入，让异步拒绝也能走下方的临时链接兜底。
    return await uploadBuffer(key, body, { contentType, acl: "public-read" })
  } catch (e) {
    // 后台任务保留供应商编号，转存失败只重试原单。
    if (artifactId) throw e
    console.warn("[shot-video] 转存 OSS 失败,回落临时 URL", e)
    return url
  }
}
