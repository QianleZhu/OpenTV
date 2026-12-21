// 阶段2:资产 AI 生图。用 asset.imagePrompt 调当前供应商生图 → 转存 OSS(public-read)。
// 复用引擎那套(getConfiguredProvider().gateway() + resolveModelId + uploadBuffer)。服务端专用。

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { resolveImageResolution, resolveImageSelection, resolveModelId } from "@/lib/ai/model-registry"
import { storageKeys } from "@/lib/storage/keys"

/// 生成一张资产图,返回可长期访问的 URL(配了 OSS 则转存 public-read,否则回落临时 URL)。
/// onTask:任务创建成功即回调(拿 taskId 落库,提交请求死了也能事后对账,见 video.ts 同款注释)。
export async function generateAssetImage(
  projectId: string,
  input: { prompt: string; model?: string; imageUrls?: string[]; size?: string; resolution?: string },
  onTask?: (taskId: string) => Promise<void>,
  existingTaskId?: string,
  artifactId?: string,
  onTempUrl?: (tempUrl: string) => Promise<void>,
  onBeforeSubmit?: () => Promise<void>,
): Promise<string> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) throw new Error("尚未配置 AI 服务密钥,请到「管理 → AI 服务」填写你的 API Key")

  const modelId = resolveImageSelection(input.model, input.resolution)
  const model = resolveModelId("image", modelId)
  const refs = input.imageUrls?.filter((u) => typeof u === "string" && u) ?? []
  let taskId = existingTaskId
  if (!taskId) {
    await onBeforeSubmit?.()
    taskId = await gateway.createImageTask({
      prompt: input.prompt,
      model,
      size: input.size ?? "16:9",
      ...(input.resolution ? { resolution: resolveImageResolution(modelId, input.resolution) } : {}), // 画质档 1K / 2K / 4K
      ...(refs.length > 0 ? { imageUrls: refs } : {}), // 传参考图 → img2img/多参考,锁形象
    })
  }
  await onTask?.(taskId)
  const [url] = await gateway.pollTask(taskId, { timeoutMs: 180_000 })
  if (!url) throw new Error("生图未返回结果")
  await onTempUrl?.(url)

  return persistToOss(projectId, url, artifactId)
}

/// 供应商临时 URL → 转存自己的 OSS(resolve 对账收结果时也要用,故导出)
export async function persistToOss(projectId: string, url: string, artifactId?: string): Promise<string> {
  if (!process.env.OSS_BUCKET) return url // 未配 OSS(如本地)直接用临时 URL 兜底
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error("供应商素材读取失败")
    const contentType = res.headers.get("content-type") ?? "image/png"
    if (artifactId && !contentType.startsWith("image/") && !contentType.includes("octet-stream")) {
      throw new Error("供应商返回的不是图片内容")
    }
    const ext = contentType.includes("jpeg") || contentType.includes("jpg")
      ? "jpg"
      : contentType.includes("webp")
        ? "webp"
        : "png"
    const body = new Uint8Array(await res.arrayBuffer())
    if (artifactId && body.byteLength === 0) throw new Error("供应商返回空图片")
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const key = storageKeys.projectAsset(projectId, `asset-${artifactId ?? crypto.randomUUID()}.${ext}`)
    // 等待 OSS 写入，让异步拒绝也能走下方的临时链接兜底。
    return await uploadBuffer(key, body, { contentType, acl: "public-read" })
  } catch (e) {
    // 后台任务保留供应商编号，转存失败只重试原单。
    if (artifactId) throw e
    console.warn("[asset-image] 转存 OSS 失败,回落临时 URL", e)
    return url
  }
}
