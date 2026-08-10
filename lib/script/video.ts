// 分镜视频生成:videoPrompt(@资产名→@imageN 锚定)+ 资产图作参考 → Seedance 参考图生视频 → 转存 OSS。
// duration 直接下发 shot.duration(4–15,schema 已锁);服务端专用。

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { resolveModelId } from "@/lib/ai/model-registry"
import { storageKeys } from "@/lib/storage/keys"
import { anchorPrompt, collectAssetRefs, refUrls } from "./refs"
import type { ScriptAsset, Shot } from "./types"

/// 通用生视频参数(独立视频节点 / 分镜视频共用)
export type VideoGenParams = {
  prompt: string
  model?: string // 规范 ID(seedance-ref / seedance-i2v / kling-o3-ref)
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
): Promise<string> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 API Key")
  const model = resolveModelId("video", params.model ?? "seedance-ref")
  const taskId = await gateway.createVideoTask({
    prompt: params.prompt,
    imageUrls: params.imageUrls ?? [],
    model,
    // 参考视频/音频:网关早就支持(evolink.ts 会发 video_urls / audio_urls),
    // 之前一直没有调用方传过——音频节点接进来后这条通路才真正被用上
    ...(params.videoUrls?.length ? { videoUrls: params.videoUrls } : {}),
    ...(params.audioUrls?.length ? { audioUrls: params.audioUrls } : {}),
    durationSec: Math.min(15, Math.max(4, Math.round(params.durationSec ?? 5))),
    aspectRatio: params.aspectRatio ?? "16:9",
    ...(params.quality ? { quality: params.quality } : {}),
    generateAudio: params.generateAudio ?? true,
  })
  await onTask?.(taskId)
  // 生视频超时 30 分钟。带参考视频/参考音频时任务更慢,20 分钟会在排队高峰误杀已经在跑的任务
  const [url] = await gateway.pollTask(taskId, { timeoutMs: 1_800_000 })
  if (!url) throw new Error("生视频未返回结果")
  return persistVideo(projectId, url)
}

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

  // @资产名 → 按模型语法的引用 token(Seedance @imageN / Kling <<<image_N>>>),按出现顺序锚定参考图
  const refs = collectAssetRefs(prompt, input.assets)
  return generateVideo(
    projectId,
    {
      prompt: anchorPrompt(prompt, refs, input.model ?? "seedance-ref"),
      imageUrls: refUrls(refs),
      model: input.model,
      durationSec: input.durationSec ?? input.shot.duration ?? 5,
      aspectRatio: input.aspectRatio,
      quality: input.quality,
      generateAudio: input.generateAudio,
    },
    onTask,
  )
}

/// 供应商临时 URL → 转存自己的 OSS(resolve 对账收结果时也要用,故导出)
export async function persistVideo(projectId: string, url: string): Promise<string> {
  if (!process.env.OSS_BUCKET) return url
  try {
    const res = await fetch(url)
    const contentType = res.headers.get("content-type") ?? "video/mp4"
    const body = new Uint8Array(await res.arrayBuffer())
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const key = storageKeys.projectAsset(projectId, `shot-${crypto.randomUUID()}.mp4`)
    return uploadBuffer(key, body, { contentType, acl: "public-read" })
  } catch (e) {
    console.warn("[shot-video] 转存 OSS 失败,回落临时 URL", e)
    return url
  }
}
