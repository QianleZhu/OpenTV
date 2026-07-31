// 工作流侧的生图:提示词 → 供应商生图 → **转存自己的 OSS** → 返回长期可用 URL。
//
// 为什么必须转存:供应商返回的是临时 URL,会过期。而视频文档是持久化的 ——
// 直接把临时 URL 存进 doc,过几天打开这个工作流,画面就全空了。
//
// 与创作侧 lib/script/asset-image.ts 是**各自独立的实现**(CLAUDE.md:两形态不为复用
// 而耦合),共用的只有底层基建:供应商注册表、模型注册表、存储。
import "server-only"

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { resolveModelId } from "@/lib/ai/model-registry"
import { storageKeys } from "@/lib/storage/keys"
import type { Aspect } from "@/lib/video-dsl/schema"

/// 生一张图,返回可长期访问的 URL。
///
/// aspect 直接当 size 传下去 —— 画幅本来就是 "9:16" 这种比例串,不用再映射一次。
/// 竖屏视频必须要竖图:横图满幅裁切会把主体切掉一半。
///
/// **refUrls 是角色一致性的关键**:传定妆图进来走 img2img / 多参考,
/// 模型就会照着那张脸画。不传的话同一个角色每张都长得不一样,一集里出现几十次,
/// 整支视频直接没法看 —— 这不是画质问题,是能不能用的问题。
export async function generateSceneImage(
  projectId: string,
  input: { prompt: string; aspect: Aspect; model?: string; refUrls?: string[] },
): Promise<string> {
  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) {
    throw new Error("尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 Evolink API Key")
  }

  const refs = (input.refUrls ?? []).filter((u) => typeof u === "string" && u.length > 0)

  const taskId = await gateway.createImageTask({
    prompt: input.prompt,
    // 模型 ID 走注册表解析(存的是规范 ID,不 hardcode 供应商 ID)
    model: resolveModelId("image", input.model),
    size: input.aspect,
    ...(refs.length > 0 ? { imageUrls: refs } : {}),
  })

  // 生图是长任务,给足超时(默认太短会在快出图时被掐掉)
  const [url] = await gateway.pollTask(taskId, { timeoutMs: 180_000 })
  if (!url) throw new Error("生图未返回结果")

  return persistToOss(projectId, url)
}

async function persistToOss(projectId: string, url: string): Promise<string> {
  // 本地没配 OSS 时回落临时 URL:开发期能看见图就行,不因此挡住整条流程
  if (!process.env.OSS_BUCKET) return url
  try {
    const res = await fetch(url)
    const contentType = res.headers.get("content-type") ?? "image/png"
    const ext = contentType.includes("jpeg") || contentType.includes("jpg")
      ? "jpg"
      : contentType.includes("webp")
        ? "webp"
        : "png"
    const body = new Uint8Array(await res.arrayBuffer())
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const key = storageKeys.projectAsset(projectId, `wf-${crypto.randomUUID()}.${ext}`)
    return uploadBuffer(key, body, { contentType, acl: "public-read" })
  } catch (e) {
    console.warn("[workflow/image] 转存 OSS 失败,回落临时 URL", e)
    return url
  }
}
