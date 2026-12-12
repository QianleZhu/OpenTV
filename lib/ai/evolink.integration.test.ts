// Evolink 真实 API 集成测试:会产生真实调用与计费,默认跳过。
// 显式运行:RUN_EVOLINK_IT=1 npm test -- evolink.integration

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { createEvolinkClient } from "./evolink"

function readEnvFile(): Record<string, string> {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8")
    const env: Record<string, string> = {}
    for (const line of raw.split("\n")) {
      const match = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
      if (match) env[match[1]] = match[2]
    }
    return env
  } catch {
    return {}
  }
}

const enabled = process.env.RUN_EVOLINK_IT === "1"
const envFile = enabled ? readEnvFile() : {}
const apiKey = process.env.EVOLINK_API_KEY ?? envFile.EVOLINK_API_KEY ?? ""

describe.skipIf(!enabled || !apiKey)("Evolink 真实 API(计费,需 RUN_EVOLINK_IT=1)", () => {
  // 惰性创建:describe 体在收集阶段总会执行,跳过时不能因缺 key 抛错炸掉整个文件
  const client = () =>
    createEvolinkClient({
      apiKey,
      baseUrl: process.env.EVOLINK_BASE_URL || envFile.EVOLINK_BASE_URL || undefined,
      chatModel: process.env.EVOLINK_CHAT_MODEL || envFile.EVOLINK_CHAT_MODEL || undefined,
    })

  it("chatComplete 能返回真实文案", async () => {
    const text = await client().chatComplete({
      messages: [
        { role: "system", content: "你是短视频文案写手,只输出正文。" },
        { role: "user", content: "用一句话(20字内)描述深海发光生物的神秘感。" },
      ],
    })
    console.log("[chat 输出]", text)
    expect(text.length).toBeGreaterThan(4)
  }, 60_000)

  it("Seedream 5.0 Flash 能真实生图并返回可访问的 URL", async () => {
    const c = client()
    const taskId = await c.createImageTask({
      prompt: "深海中发光的水母群,幽蓝色调,电影感,竖屏构图",
      model: "doubao-seedream-5.0-flash",
      size: "9:16",
      resolution: "1K",
    })
    console.log("[任务 ID]", taskId)
    expect(taskId).toMatch(/^task-/)

    const results = await c.pollTask(taskId, { timeoutMs: 240_000 })
    console.log("[生图结果]", results)
    expect(results.length).toBeGreaterThan(0)
    expect(results[0]).toMatch(/^https?:\/\//)
  }, 300_000)
})
