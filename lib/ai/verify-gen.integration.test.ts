// 生成栈补充验证(真实计费):OSS 上传 + TTS 音色。默认跳过。
// 运行:RUN_GEN_VERIFY=1 npx vitest run lib/ai/verify-gen.integration.test.ts
// 结果(URL/错误)写入 VERIFY_OUT 指定文件(vitest 会吞 console.log,用文件才抓得到)。

import { appendFileSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// vitest 不自动加载 .env,这里手动灌进 process.env(OSS 客户端在模块加载时读 env)
try {
  const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const OUT = process.env.VERIFY_OUT || resolve(process.cwd(), "verify-gen-out.txt")
function record(line: string) {
  appendFileSync(OUT, line + "\n")
}

const enabled = process.env.RUN_GEN_VERIFY === "1"
const apiKey = process.env.EVOLINK_API_KEY ?? ""

describe.skipIf(!enabled || !apiKey)("生成栈补充验证(计费)", () => {
  const client = async () => {
    const { createEvolinkClient } = await import("./evolink")
    return createEvolinkClient({
      apiKey,
      baseUrl: process.env.EVOLINK_BASE_URL || undefined,
      chatModel: process.env.EVOLINK_CHAT_MODEL || undefined,
    })
  }

  it("OSS uploadBuffer 能写入并返回公开 URL", async () => {
    const { uploadBuffer, storageKeys } = await import("../storage")
    const key = storageKeys.projectAsset("verify", `oss-check-${Date.now()}.txt`)
    const url = await uploadBuffer(key, new TextEncoder().encode("hello-oss"), {
      acl: "public-read",
      contentType: "text/plain",
    })
    record(`OSS_OK ${url}`)
    expect(url).toMatch(/^https?:\/\//)
  }, 60_000)

  it("TTS 默认音色能出音频", async () => {
    const c = await client()
    const taskId = await c.createSpeechTask({ prompt: "冰爽此刻，属于我们。" })
    const urls = await c.pollTask(taskId, { timeoutMs: 120_000 })
    record(`TTS_DEFAULT_OK ${urls[0]}`)
    expect(urls[0]).toMatch(/^https?:\/\//)
  }, 180_000)

  it("TTS 清凉女声(zh_female_shaonv)能出音频", async () => {
    const c = await client()
    try {
      const taskId = await c.createSpeechTask({
        prompt: "热爱，从不停歇。",
        voice: "zh_female_shaonv",
      })
      const urls = await c.pollTask(taskId, { timeoutMs: 120_000 })
      record(`TTS_SHAONV_OK ${urls[0]}`)
      expect(urls[0]).toMatch(/^https?:\/\//)
    } catch (e) {
      record(`TTS_SHAONV_FAIL ${e instanceof Error ? e.message : e}`)
      throw e
    }
  }, 180_000)

  it("TTS 御姐女声(zh_female_yujie)能出音频", async () => {
    const c = await client()
    try {
      const taskId = await c.createSpeechTask({
        prompt: "自由，是我的节奏。",
        voice: "zh_female_yujie",
      })
      const urls = await c.pollTask(taskId, { timeoutMs: 120_000 })
      record(`TTS_YUJIE_OK ${urls[0]}`)
      expect(urls[0]).toMatch(/^https?:\/\//)
    } catch (e) {
      record(`TTS_YUJIE_FAIL ${e instanceof Error ? e.message : e}`)
      throw e
    }
  }, 180_000)
})
