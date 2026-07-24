// Agent 循环真实模型集成测试:会产生真实 LLM 调用与计费,默认跳过。
// 显式运行:RUN_AGENT_IT=1 npm test -- agent-loop.integration
// 只验证「真模型 + system 装配 + 工具循环」这条链路是通的(创作对话顾问:列计划 + 出文本)。

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { generateText, stepCountIs } from "ai"
import { createOpenAI } from "@ai-sdk/openai"
import { buildAgentTools, type AgentToolDeps } from "./tools"
import { assembleSystemPrompt } from "./system-prompt"
import { comicDramaSkill } from "./skills/comic-drama"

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

const enabled = process.env.RUN_AGENT_IT === "1"
const envFile = enabled ? readEnvFile() : {}
const apiKey = process.env.EVOLINK_API_KEY ?? envFile.EVOLINK_API_KEY ?? ""
const baseUrl = (
  process.env.EVOLINK_CHAT_BASE_URL ?? envFile.EVOLINK_CHAT_BASE_URL ?? "https://direct.evolink.ai"
).replace(/\/$/, "")

describe.skipIf(!enabled || !apiKey)("Agent 循环真实模型(计费,需 RUN_AGENT_IT=1)", () => {
  it(
    "真模型能按 system 契约列计划(plan_todos)并给出文本",
    { timeout: 180_000 },
    async () => {
      const deps: AgentToolDeps = {
        projectId: "p-it",
        userId: "u-it",
        skill: comicDramaSkill,
        promptSkills: [],
      }

      const provider = createOpenAI({ baseURL: `${baseUrl}/v1`, apiKey })
      const result = await generateText({
        model: provider.chat(envFile.EVOLINK_CHAT_MODEL || "gpt-5.1-chat"),
        system: assembleSystemPrompt({
          skill: comicDramaSkill,
          projectSummary: "素材库:0 件",
        }),
        prompt:
          "帮我做一集斗破苍穹 30 秒快斗的短片。本轮先用 plan_todos 列一个简短的推进计划,再给我一版剧本文本。",
        tools: buildAgentTools(deps),
        stopWhen: stepCountIs(8),
      })

      const toolNames = result.steps.flatMap((s) => s.toolCalls.map((c) => c.toolName))
      console.log("工具调用序列:", toolNames.join(" → "))

      // 计划先行(plan_todos)是 system 铁律,真模型应遵守;并产出正文
      expect(toolNames).toContain("plan_todos")
      expect(result.text.trim().length).toBeGreaterThan(0)
    },
  )
})
