// Agent 循环真实模型集成测试:会产生真实 LLM 调用与计费,默认跳过。
// 显式运行:RUN_AGENT_IT=1 npm test -- agent-loop.integration
// 假库注入 → 零 DB 污染;只验证「真模型 + system 装配 + 工具循环」这条链路是通的。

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
    "真模型能按 system 契约调用工具把剧本写进(假)内容库",
    { timeout: 180_000 },
    async () => {
      const contents: Record<string, unknown>[] = []
      const workflows: Record<string, unknown>[] = []
      let seq = 0
      const deps: AgentToolDeps = {
        projectId: "p-it",
        userId: "u-it",
        skill: comicDramaSkill,
        triggerRun: async () => ({ ok: true, runId: "run-it" }),
        db: {
          contentObject: {
            async create(args: unknown) {
              const row = { id: `c${++seq}`, ...(args as { data: object }).data }
              contents.push(row)
              return { id: row.id as string }
            },
            async findFirst() {
              return null
            },
            async update() {
              return { id: "c1" }
            },
          },
          workflowDefinition: {
            async create(args: unknown) {
              const row = { id: `w${++seq}`, ...(args as { data: object }).data }
              workflows.push(row)
              return { id: row.id as string, name: (row as unknown as { name: string }).name }
            },
          },
          workflowRun: { async findUnique() { return null } },
        } as unknown as AgentToolDeps["db"],
      }

      const provider = createOpenAI({ baseURL: `${baseUrl}/v1`, apiKey })
      const result = await generateText({
        model: provider.chat(envFile.EVOLINK_CHAT_MODEL || "gpt-5.1-chat"),
        system: assembleSystemPrompt({
          skill: comicDramaSkill,
          projectSummary: "内容库:\n(空)\n工作流:\n(空)\n素材库:0 件",
        }),
        prompt:
          "帮我做一集斗破苍穹 30 秒快斗(2 个角色即可)。本轮只需要:列出计划,然后把剧本内容写进内容库。不要创建工作流,不要运行。",
        tools: buildAgentTools(deps),
        stopWhen: stepCountIs(8),
      })

      const toolNames = result.steps.flatMap((s) => s.toolCalls.map((c) => c.toolName))
      console.log("工具调用序列:", toolNames.join(" → "))
      console.log("落库内容对象:", contents.length, "工作流:", workflows.length)

      // 契约:至少调用了 upsert_content 且内容真的进了(假)库,kind = 漫剧模板
      expect(toolNames).toContain("upsert_content")
      expect(contents.length).toBeGreaterThan(0)
      expect((contents[0] as { kind?: string }).kind).toBe("comic_drama")
      // 计划先行(plan_todos)是 system 铁律,真模型应遵守
      expect(toolNames).toContain("plan_todos")
    },
  )
})
