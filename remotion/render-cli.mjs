// 独立 Remotion 渲染进程(不属于 Next/Turbopack 模块图——由 lib/video/render.ts 用路径 spawn)。
// 只做渲染:读 props JSON → 打包 remotion/index.ts → 渲染 PromoVideo → 输出到 outPath。
// OSS 上传等留在 render.ts(Next 环境)里做,这里保持纯 Remotion,把 @remotion/* 隔离出 Next 图。
//
// 用法: node remotion/render-cli.mjs <propsPath> <outPath> [codec]
import { bundle } from "@remotion/bundler"
import { ensureBrowser, selectComposition, renderMedia } from "@remotion/renderer"
import { readFileSync } from "node:fs"
import path from "node:path"

const propsPath = process.argv[2]
const outPath = process.argv[3]
const codec = process.argv[4] || "h264"
if (!propsPath || !outPath) {
  console.error("usage: node remotion/render-cli.mjs <propsPath> <outPath> [codec]")
  process.exit(2)
}

const props = JSON.parse(readFileSync(propsPath, "utf8"))

await ensureBrowser()
const serveUrl = await bundle({ entryPoint: path.join(process.cwd(), "remotion", "index.ts") })
const composition = await selectComposition({ serveUrl, id: "PromoVideo", inputProps: props })
await renderMedia({ composition, serveUrl, codec, outputLocation: outPath, inputProps: props })
console.log("RENDER_CLI_OK", outPath)
