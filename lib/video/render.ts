// Remotion 渲染服务（"剪辑师"合成层的服务端入口）。
//
// 流程：校验入参 → 打包合成入口(Remotion 自带 webpack，独立于 Next) → 选中合成
//       (calculateMetadata 据 props 算时长/尺寸) → renderMedia 渲染 mp4(自带 ffmpeg)
//       → 传 OSS(public-read) → 返回自家 URL。
//
// 依赖隔离：@remotion/bundler / @remotion/renderer 是 Node-only、含原生二进制，
//   这里【lazy-import】进函数体（遵循 node-spec：重依赖别在模块顶层静态引），
//   并在 next.config.mjs 里列入 serverExternalPackages，避免 Next 打包它们。
//
// TODO(CJK 字体)：无头 chromium 通常不带中文字体，服务器渲染中文字幕可能变豆腐块。
//   跨平台稳出中文需在合成里加载字体（@remotion/google-fonts 的 Noto Sans SC，
//   或把字体放 remotion/fonts 用 FontFace 注入）。本地 macOS 一般能命中 PingFang。
// TODO(性能)：当前每次渲染都重新 bundle()。高频使用时应缓存 serveUrl / 复用 bundle。
import path from "node:path"
import os from "node:os"
import fs from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { promoVideoSchema } from "@/remotion/schema"
import { uploadBuffer, storageKeys } from "@/lib/storage"

export interface RenderPromoOptions {
  /// 用于 OSS key 前缀（projects/{projectId}/assets/compositions/...）
  projectId: string
  /// 待校验的合成入参（PromoVideo schema）
  input: unknown
  /// 编码，默认 h264（.mp4）
  codec?: "h264" | "h265"
}

export interface RenderPromoResult {
  /// 成片的公开访问 URL
  url: string
  durationSec: number
  storageKey: string
  width: number
  height: number
}

export async function renderPromoVideo({
  projectId,
  input,
  codec = "h264",
}: RenderPromoOptions): Promise<RenderPromoResult> {
  // 0. 校验 + 补默认值（用项目 zod v4）
  const props = promoVideoSchema.parse(input)

  // 1. lazy-import 重依赖
  const { bundle } = await import("@remotion/bundler")
  const { ensureBrowser, selectComposition, renderMedia } = await import(
    "@remotion/renderer"
  )

  // 首次渲染会下载无头 chromium（约 150MB，缓存后复用）
  await ensureBrowser()

  // 2. 打包合成入口
  const entryPoint = path.join(process.cwd(), "remotion", "index.ts")
  const serveUrl = await bundle({ entryPoint })

  // 3. 选中合成（calculateMetadata 据 props 算出时长/尺寸/帧率）
  const composition = await selectComposition({
    serveUrl,
    id: "PromoVideo",
    inputProps: props,
  })

  // 4. 渲染到临时 mp4
  const outPath = path.join(os.tmpdir(), `promo-${randomUUID()}.mp4`)
  try {
    await renderMedia({
      composition,
      serveUrl,
      codec,
      outputLocation: outPath,
      inputProps: props,
    })

    // 5. 传 OSS（public-read，供预览/发布；与其它生成媒体一致的公开策略）
    const body = await fs.readFile(outPath)
    const storageKey = storageKeys.projectAsset(
      projectId,
      `compositions/${randomUUID()}.mp4`,
    )
    const url = await uploadBuffer(storageKey, body, {
      acl: "public-read",
      contentType: "video/mp4",
    })

    return {
      url,
      storageKey,
      durationSec: composition.durationInFrames / composition.fps,
      width: composition.width,
      height: composition.height,
    }
  } finally {
    await fs.rm(outPath, { force: true })
  }
}
