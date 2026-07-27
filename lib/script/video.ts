// 分镜视频生成:videoPrompt(@资产名→@图片N 锚定)+ 资产图作参考 → Seedance 参考图生视频 → 转存 OSS。
// duration 直接下发 shot.duration(4–15,schema 已锁);服务端专用。

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { resolveModelId } from "@/lib/ai/model-registry"
import { storageKeys } from "@/lib/storage/keys"
import { anchorPrompt, collectAssetRefs, refUrls } from "./refs"
import type { ScriptAsset, Shot } from "./types"

export async function generateShotVideo(
  projectId: string,
  input: { shot: Shot; assets: ScriptAsset[]; model?: string },
): Promise<string> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("AI 服务未配置(缺少 EVOLINK_API_KEY)")
  const prompt = input.shot.videoPrompt?.trim()
  if (!prompt) throw new Error("该分镜还没有视频运动提示词,请先在阶段3 合成")

  // @资产名 → @图片N:按提示词出现顺序锚定参考图(Seedance 官方 @ 引用规范)
  const refs = collectAssetRefs(prompt, input.assets)
  const finalPrompt = anchorPrompt(prompt, refs)

  const model = resolveModelId("video", input.model ?? "seedance-ref")
  const taskId = await gateway.createVideoTask({
    prompt: finalPrompt,
    imageUrls: refUrls(refs),
    model,
    durationSec: input.shot.duration ?? 5,
    aspectRatio: "16:9",
    generateAudio: true,
  })
  const [url] = await gateway.pollTask(taskId, { timeoutMs: 1_200_000 }) // 生视频超时 20 分钟
  if (!url) throw new Error("生视频未返回结果")
  return persistVideo(projectId, url)
}

async function persistVideo(projectId: string, url: string): Promise<string> {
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
