// 产物转存(模板收口):供应商返回的都是临时 URL,统一下载 → 传 OSS → 换成自家 URL。
// 挂在 execute-node 的生产路径上,任何新节点/新供应商的产物自动享受,无需各自实现。
// 单个产物转存失败不炸运行:保留临时 URL(至少 run 详情里还能看),记警告。

import { randomUUID } from "node:crypto"
import { storageKeys } from "@/lib/storage/keys"

export type ArtifactMeta = {
  projectId: string
  runId: string
  nodeId: string
}

export type ArtifactDeps = {
  fetchImpl: (url: string) => Promise<{
    ok: boolean
    status: number
    headers: { get(name: string): string | null }
    arrayBuffer(): Promise<ArrayBuffer>
  }>
  /// 上传并返回公开访问 URL(生产用 lib/storage 的 uploadBuffer)
  upload: (params: {
    key: string
    body: Uint8Array
    contentType?: string
  }) => Promise<string>
}

const EXT_BY_CONTENT_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
}

function extensionOf(contentType: string | null, url: string): string {
  if (contentType) {
    const ext = EXT_BY_CONTENT_TYPE[contentType.split(";")[0].trim()]
    if (ext) return ext
  }
  const match = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i)
  return match ? match[1].toLowerCase() : "bin"
}

/// 只转存外部 http(s) 临时地址;本地路径、stub://、已在自家 OSS 的都不动
function isRemoteTemporaryUrl(url: string): boolean {
  if (!/^https?:\/\//.test(url)) return false
  const ossHost = process.env.OSS_CDN_URL || process.env.OSS_BUCKET
  if (ossHost && url.includes(ossHost)) return false
  return true
}

export async function persistOutputArtifacts(
  outputs: Record<string, unknown>,
  meta: ArtifactMeta,
  deps: ArtifactDeps,
  /// 只转存媒体端口(image/video/audio);结构化/文本端口即使恰好有 url 字段也不碰,
  /// 避免把 Interface/Agent 输出里的普通链接当媒体误抓、误传、改坏结构。
  mediaPorts: ReadonlySet<string>,
): Promise<Record<string, unknown>> {
  const persisted: Record<string, unknown> = { ...outputs }

  for (const [port, value] of Object.entries(outputs)) {
    if (!mediaPorts.has(port)) continue
    if (!value || typeof value !== "object") continue
    const url = (value as { url?: unknown }).url
    if (typeof url !== "string" || !isRemoteTemporaryUrl(url)) continue

    try {
      const response = await deps.fetchImpl(url)
      if (!response.ok) throw new Error(`下载失败(HTTP ${response.status})`)

      const contentType = response.headers.get("content-type")
      const ext = extensionOf(contentType, url)
      const key = storageKeys.projectAsset(
        meta.projectId,
        `runs/${meta.runId}/${meta.nodeId}/${port}-${randomUUID().slice(0, 8)}.${ext}`,
      )
      const body = new Uint8Array(await response.arrayBuffer())
      const publicUrl = await deps.upload({
        key,
        body,
        contentType: contentType ?? undefined,
      })

      persisted[port] = {
        ...(value as Record<string, unknown>),
        url: publicUrl,
        /// 供应商原始临时地址,留作溯源
        sourceUrl: url,
        storageKey: key,
      }
    } catch (error) {
      console.warn(
        `[persist-artifacts] 产物转存失败,保留临时 URL(run=${meta.runId} node=${meta.nodeId} port=${port}):`,
        error instanceof Error ? error.message : error,
      )
    }
  }

  return persisted
}
