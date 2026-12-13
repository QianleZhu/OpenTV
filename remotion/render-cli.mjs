// 独立 Remotion 渲染进程(不属于 Next/Turbopack 模块图——由 lib/video/render.ts 用路径 spawn)。
// 只做渲染:读 props JSON → 打包 remotion/index.ts → 渲染指定合成 → 输出到 outPath。
// OSS 上传等留在 render.ts(Next 环境)里做,这里保持纯 Remotion,把 @remotion/* 隔离出 Next 图。
//
// 用法: node remotion/render-cli.mjs <propsPath> <outPath> [codec] [compositionId]
import { ensureBrowser, selectComposition, renderMedia } from "@remotion/renderer"
import { resolveServeUrl } from "./bundle-cache.mjs"
import { readFileSync } from "node:fs"

const propsPath = process.argv[2]
const outPath = process.argv[3]
const codec = process.argv[4] || "h264"
const id = process.argv[5] || "PromoVideo"
if (!propsPath || !outPath) {
  console.error("usage: node remotion/render-cli.mjs <propsPath> <outPath> [codec] [compositionId]")
  process.exit(2)
}

const props = JSON.parse(readFileSync(propsPath, "utf8"))

// 并发 = 同时开几个无头 Chrome 标签渲帧。默认 1,因为部署目标是 2c2g 的小机器:
// 实测(1080×1920 / 240 帧)默认并发峰值 1418MB、并发=1 只要 809MB——2GB 的机器上
// 前者必 OOM。核多内存大的机器可以用 REMOTION_CONCURRENCY 调上去换速度。
const concurrency = Math.max(1, Number(process.env.REMOTION_CONCURRENCY ?? 1))

// 视频帧缓存上限。Remotion 默认按「可用内存的一半」自取,在小机器上不可预测,所以钉死。
// ⚠️ 实测:这个值对峰值内存【没有可观测影响】(192MB vs 64MB → 1536MB vs 1593MB,噪声内)。
// 真实视频合成的峰值在无头 Chrome(约 750-800MB,解码 1080p 源)与 Rust compositor
// (约 300MB)身上,不在这个缓存里。留着只为「可预测」,别当成省内存的手段。
const mediaCacheSizeInBytes = Math.max(64, Number(process.env.REMOTION_MEDIA_CACHE_MB ?? 192)) * 1024 * 1024

await ensureBrowser()
// 产物包按内容哈希缓存在磁盘上:第二次起不再跑 esbuild(省内存也省时间)
const serveUrl = await resolveServeUrl()
const composition = await selectComposition({ serveUrl, id, inputProps: props })
let reported = 0
await renderMedia({
  composition,
  serveUrl,
  codec,
  outputLocation: outPath,
  inputProps: props,
  concurrency,
  mediaCacheSizeInBytes,
  // 按百分比向后台任务回报，避免每渲一帧就产生一次数据库写入。
  onProgress: ({ progress }) => {
    const percent = Math.min(99, Math.floor(progress * 100))
    if (percent >= reported + 5) {
      reported = percent
      console.log("RENDER_PROGRESS", percent)
    }
  },
})
console.log("RENDER_CLI_OK", outPath)
