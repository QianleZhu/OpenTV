import { currentTask, providerRequest } from "./tasks/provider"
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

/// 单张图最多试几次。
///
/// ⚠️ 别把失败一概当成限流。实测定妆图**串行**跑照样连失败 3 次,说明至少有一类失败
/// 是**确定性的**(同样的提示词重试多少次都失败)—— 多半是内容被模型策略拒掉。
/// 重试只对瞬时故障有用;确定性失败要靠换模型 / 改提示词解决,所以次数不必给多。
const MAX_ATTEMPTS = 3
const RETRY_BACKOFF_MS = 1500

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
    throw new Error("尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 API Key")
  }

  const refs = (input.refUrls ?? []).filter((u) => typeof u === "string" && u.length > 0)

  // 重试(spec §3.5 要求的那条)。只救得了瞬时故障;确定性失败会原样失败三次,
  // 这时日志里的 prompt 就是唯一线索。
  let lastError: unknown
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const taskId = await providerRequest(() => gateway.createImageTask({
        prompt: input.prompt,
        // 模型 ID 走注册表解析(存的是规范 ID,不 hardcode 供应商 ID)
        model: resolveModelId("image", input.model),
        size: input.aspect,
        ...(refs.length > 0 ? { imageUrls: refs } : {}),
      }))

      // 生图是长任务,超时 5 分钟(2026-08-05 用户拍板):高并发下供应商排队变长,
      // 3 分钟会把快出图的任务掐死在最后一刻。
      const [url] = await gateway.pollTask(taskId, { timeoutMs: 300_000 })
      if (!url) throw new Error("生图任务完成但没有返回结果")

      return await persistToOss(projectId, url)
    } catch (error) {
      if (currentTask.getStore()) throw error
      lastError = error
      // 服务端必须记一笔:之前只把 warn 推给前端,日志里什么都没有,
      // 失败了完全没法查是限流、内容审核还是超时。
      // 把提示词一起打出来:供应商的失败文案是通用的(总在说「检查图片格式/URL」),
      // 光看它分不清是**内容被拒**还是基建问题。看哪些提示词失败、哪些成功,才能判断。
      console.warn(
        `[workflow/image] 第 ${attempt}/${MAX_ATTEMPTS} 次生图失败` +
          ` [model=${resolveModelId("image", input.model)} size=${input.aspect} refs=${refs.length}]` +
          `\n  prompt: ${input.prompt.slice(0, 220)}${input.prompt.length > 220 ? "…" : ""}` +
          `\n  error: ${error instanceof Error ? error.message : String(error)}`,
      )
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS * attempt))
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/// 转存已生成的图片；存储失败时使用供应商链接，避免重新发起生图。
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
    // 等待 OSS 写入，让异步拒绝也能走下方的临时链接兜底。
    return await uploadBuffer(key, body, { contentType, acl: "public-read" })
  } catch (e) {
    console.warn("[workflow/image] 转存 OSS 失败,回落临时 URL", e)
    return url
  }
}
