// 预热 Remotion 产物包(Docker 构建期跑一次)。
// 这样线上第一条渲染就不用现打包:省掉 esbuild 那份内存尖峰和几秒钟。
import { resolveServeUrl } from "./bundle-cache.mjs"

const serveUrl = await resolveServeUrl()
console.log("PREBUNDLE_OK", serveUrl)
