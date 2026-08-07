// 生产(真实计费):可乐宣传片素材。默认跳过。
// 英雄图:  RUN_PRODUCE=hero  npx vitest run lib/ai/produce.integration.test.ts
// 结果 URL / 本地路径写入 PRODUCE_OUT;素材存到 ASSET_DIR。

import { appendFileSync, writeFileSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// vitest 不自动加载 .env,手动灌入
try {
  const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const OUT = process.env.PRODUCE_OUT || resolve(process.cwd(), "produce-out.txt")
const ASSET_DIR = process.env.ASSET_DIR || process.cwd()
const apiKey = process.env.EVOLINK_API_KEY ?? ""
const stage = process.env.RUN_PRODUCE ?? ""

// 英雄图提示词:冰镇红色可乐罐,黑金布光,电影级产品广告
const HERO_PROMPT = [
  "Cinematic product hero shot of an ice-cold classic red aluminum soda can,",
  "covered in fresh condensation water droplets, resting on a dark glossy reflective surface",
  "with scattered crystal-clear ice cubes, dramatic black-and-gold studio lighting,",
  "single hard key light plus warm golden rim light carving the can silhouette,",
  "deep pure-black background, subtle golden glow, macro detail, razor sharp,",
  "high-end commercial advertising photography, premium, moody, cinematic color grading,",
  "no text, no logo, 16:9 horizontal composition",
].join(" ")

describe.skipIf(stage !== "hero" || !apiKey)("生产:英雄图", () => {
  it("seedream-4.5 生成可乐英雄图 → 存 OSS + 本地", async () => {
    const { createEvolinkClient } = await import("./evolink")
    const { resolveModelId } = await import("./model-registry")
    const { uploadBuffer, storageKeys } = await import("../storage")

    const c = createEvolinkClient({
      apiKey,
      baseUrl: process.env.EVOLINK_BASE_URL || undefined,
    })
    const model = resolveModelId("image", "seedream-4.5")

    const taskId = await c.createImageTask({
      prompt: HERO_PROMPT,
      model,
      size: "16:9",
      quality: "2K",
    })
    const urls = await c.pollTask(taskId, { timeoutMs: 240_000 })
    const srcUrl = urls[0]
    expect(srcUrl).toMatch(/^https?:\/\//)

    // 下载 → 存本地(便于肉眼判质量) + 传 OSS(稳定公开 URL,后续喂 Seedance)
    const resp = await fetch(srcUrl)
    const buf = new Uint8Array(await resp.arrayBuffer())
    const localPath = resolve(ASSET_DIR, "hero-cola.png")
    writeFileSync(localPath, buf)

    const key = storageKeys.projectAsset("cola-promo", `hero/hero-cola-${Date.now()}.png`)
    const ossUrl = await uploadBuffer(key, buf, {
      acl: "public-read",
      contentType: resp.headers.get("content-type") || "image/png",
    })

    appendFileSync(OUT, `HERO_SRC ${srcUrl}\nHERO_OSS ${ossUrl}\nHERO_LOCAL ${localPath}\n`)
    expect(ossUrl).toMatch(/^https?:\/\//)
  }, 300_000)
})

// 从 PRODUCE_OUT 里读回上一步的英雄图直链(避免超长签名 URL 走命令行)
function readHeroSrc(): string {
  try {
    const lines = readFileSync(OUT, "utf8").split("\n")
    const line = [...lines].reverse().find((l) => l.startsWith("HERO_SRC "))
    return line ? line.slice("HERO_SRC ".length).trim() : ""
  } catch {
    return ""
  }
}

describe.skipIf(stage !== "video" || !apiKey)("生产:Seedance 参考图视频", () => {
  it("英雄图为参考 → 生成 5s 视频(验 @imageN + 参考图链路)", async () => {
    const { createEvolinkClient } = await import("./evolink")
    const { resolveModelId } = await import("./model-registry")
    const { uploadBuffer, storageKeys } = await import("../storage")

    const heroUrl = process.env.HERO_URL || readHeroSrc()
    expect(heroUrl).toMatch(/^https?:\/\//)

    const c = createEvolinkClient({
      apiKey,
      baseUrl: process.env.EVOLINK_BASE_URL || undefined,
    })
    const model = resolveModelId("video", "seedance-ref")

    // 参考图映射直接写进提示词(所见即所发,与 generate-video-reference 现在的行为一致:原样下发)。
    // 音频:generateAudio 是总开关(开),细粒度靠提示词——只要同期特效音、明确禁 BGM。
    const prompt =
      "参考素材映射:可乐=@image1。\n" +
      "电影级产品广告镜头:@image1 冰镇红色可乐罐,镜头极缓慢推近并轻微环绕," +
      "水珠沿罐身缓缓滑落,金色轮廓光流动,冰块微微反光,深黑背景,premium 高级质感,电影调色。\n" +
      "音效:保留真实同期特效音(冰块轻碰、水珠滑落、罐身金属细响);" +
      "不要任何背景音乐、BGM、配乐、旋律。"

    const taskId = await c.createVideoTask({
      prompt,
      imageUrls: [heroUrl],
      model,
      durationSec: 5,
      aspectRatio: "16:9",
      generateAudio: true,
    })
    const urls = await c.pollTask(taskId, { timeoutMs: 600_000 })
    const srcUrl = urls[0]
    expect(srcUrl).toMatch(/^https?:\/\//)

    const resp = await fetch(srcUrl)
    const buf = new Uint8Array(await resp.arrayBuffer())
    const localPath = resolve(ASSET_DIR, "clip-hero.mp4")
    writeFileSync(localPath, buf)

    const key = storageKeys.projectAsset("cola-promo", `clips/clip-hero-${Date.now()}.mp4`)
    const ossUrl = await uploadBuffer(key, buf, {
      acl: "public-read",
      contentType: resp.headers.get("content-type") || "video/mp4",
    })
    appendFileSync(OUT, `CLIP_SRC ${srcUrl}\nCLIP_OSS ${ossUrl}\nCLIP_LOCAL ${localPath}\n`)
    expect(ossUrl).toMatch(/^https?:\/\//)
  }, 700_000)
})

describe.skipIf(stage !== "music")("生产:上传 BGM 音乐资产", () => {
  it("上传本地音乐到 OSS(项目音乐资产)", async () => {
    const { uploadBuffer, storageKeys } = await import("../storage")
    const src = process.env.MUSIC_SRC
    if (!src) throw new Error("缺少 MUSIC_SRC(本地音乐文件路径)")
    const buf = readFileSync(src)
    const prefix = process.env.MUSIC_PROJECT || "cola-promo"
    const base = (src.split("/").pop() || "music.m4a").replace(/[^\w.-]+/g, "-")
    const key = storageKeys.projectAsset(prefix, `music/${base}`)
    const url = await uploadBuffer(key, buf, {
      acl: "public-read",
      contentType: "audio/mp4",
    })
    appendFileSync(OUT, `MUSIC_OSS ${url}\n`)
    expect(url).toMatch(/^https?:\/\//)
  }, 120_000)
})
