// Remotion 产物包的磁盘缓存。
//
// 为什么要它:渲染是 spawn 出来的独立进程,每次都从零跑一遍 bundle()(内部就是 esbuild),
// 那是 node 父进程内存的大头(实测父进程 750MB / 进程树峰值 809MB),也吃掉大半耗时。
// 进程内缓存救不了「每次新进程」,所以把产物落到磁盘按内容哈希复用。
//
// 命中条件:remotion/ 下所有源文件的内容 + Remotion 版本 都没变。
// 改了合成代码 → 哈希变 → 自动重打,不用手动清缓存。
//
// 目录优先级:REMOTION_BUNDLE_DIR → .next/cache/remotion-bundle → 系统临时目录。
// (镜像里 .next 是 node 用户可写的;万一不可写就回落 tmp,不让渲染因为缓存失败而崩。)

import { bundle } from "@remotion/bundler"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const ENTRY = path.join(process.cwd(), "remotion", "index.ts")
// 独立渲染进程的 webpack 不继承 Next 的路径别名。
const bundleOptions = {
  entryPoint: ENTRY,
  webpackOverride: (config) => ({
    ...config,
    resolve: { ...config.resolve, alias: { ...config.resolve?.alias, "@": process.cwd() } },
  }),
}

/// remotion/ 目录下所有源文件的内容哈希(排除缓存目录自身)
function sourceHash() {
  const root = path.join(process.cwd(), "remotion")
  const hash = createHash("sha256")

  const walk = (dir) => {
    for (const entry of readdirSync(dir).sort()) {
      const full = path.join(dir, entry)
      const stat = statSync(full)
      if (stat.isDirectory()) {
        walk(full)
      } else {
        hash.update(path.relative(root, full))
        hash.update(readFileSync(full))
      }
    }
  }
  walk(root)
  // 剪辑合成依赖这些业务文件；改动后必须重打，避免预览和导出使用不同排期。
  for (const dependency of ["lib/video-dsl/compile.ts", "lib/video-dsl/schema.ts", "lib/workflow/edit-schema.ts", "lib/workflow/initialize-edit.ts", "lib/uid.ts"]) {
    const full = path.join(process.cwd(), dependency)
    hash.update(dependency)
    hash.update(readFileSync(full))
  }

  // Remotion 自己升级了也要重打
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(process.cwd(), "node_modules", "remotion", "package.json"), "utf8"),
    )
    hash.update(String(pkg.version))
  } catch {
    /* 拿不到版本就只按源文件算 */
  }
  return hash.digest("hex").slice(0, 16)
}

function cacheRoot() {
  if (process.env.REMOTION_BUNDLE_DIR) return process.env.REMOTION_BUNDLE_DIR
  return path.join(process.cwd(), ".next", "cache", "remotion-bundle")
}

/// 返回可直接交给 renderMedia 的 serveUrl(本地产物目录)。命中缓存就不打包。
export async function resolveServeUrl() {
  const hash = sourceHash()

  for (const root of [cacheRoot(), path.join(os.tmpdir(), "opentv-remotion-bundle")]) {
    const dir = path.join(root, hash)
    // 命中:目录里有 index.html 就说明上次打完了
    if (existsSync(path.join(dir, "index.html"))) {
      console.log(`BUNDLE_CACHE_HIT ${dir}`)
      return dir
    }
    try {
      mkdirSync(dir, { recursive: true })
      const serveUrl = await bundle({ ...bundleOptions, outDir: dir })
      console.log(`BUNDLE_CACHE_MISS ${dir}`)
      return serveUrl
    } catch (error) {
      // 这个根目录不可写(镜像里 root 拥有的路径)→ 换下一个候选
      console.warn(`[bundle-cache] ${root} 不可用:${error instanceof Error ? error.message : error}`)
    }
  }
  // 两个候选都不行:退回原来的行为(打到 Remotion 默认的临时目录),至少能渲
  console.warn("[bundle-cache] 缓存不可用,回落到一次性打包")
  return bundle(bundleOptions)
}
