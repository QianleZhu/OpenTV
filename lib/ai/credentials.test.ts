import { describe, expect, it } from "vitest"
import {
  currentAiCredentials,
  requireAiCredentials,
  runWithAiCredentials,
  type AiCredentials,
} from "./credentials"

const creds: AiCredentials = { apiKey: "sk-org-a" }

describe("AI 凭证上下文", () => {
  it("上下文外没有凭证", () => {
    expect(currentAiCredentials()).toBeUndefined()
  })

  it("上下文外取凭证会报错并指路设置页", () => {
    expect(() => requireAiCredentials()).toThrow("设置 → AI 服务")
  })

  it("上下文内能取到", () => {
    runWithAiCredentials(creds, () => {
      expect(requireAiCredentials().apiKey).toBe("sk-org-a")
    })
  })

  it("await 之后仍然是同一份(异步续接继承上下文)", async () => {
    await runWithAiCredentials(creds, async () => {
      await new Promise((r) => setTimeout(r, 1))
      expect(currentAiCredentials()?.apiKey).toBe("sk-org-a")
    })
  })

  it("分离执行的后台任务继承启动时的上下文", async () => {
    // startStoryboard 那种 `void runJob(...)`:handler 返回后还在跑,但凭证要跟着
    let captured: string | undefined
    const detached = runWithAiCredentials(creds, () => {
      return (async () => {
        await new Promise((r) => setTimeout(r, 5))
        captured = currentAiCredentials()?.apiKey
      })()
    })
    await detached
    expect(captured).toBe("sk-org-a")
  })

  it("并发的两个组织互不串台", async () => {
    const results: string[] = []
    await Promise.all([
      runWithAiCredentials({ apiKey: "sk-org-1" }, async () => {
        await new Promise((r) => setTimeout(r, 5))
        results.push(requireAiCredentials().apiKey)
      }),
      runWithAiCredentials({ apiKey: "sk-org-2" }, async () => {
        await new Promise((r) => setTimeout(r, 1))
        results.push(requireAiCredentials().apiKey)
      }),
    ])
    expect(results.sort()).toEqual(["sk-org-1", "sk-org-2"])
  })

  it("空 key 视为未配置", () => {
    runWithAiCredentials({ apiKey: "" }, () => {
      expect(() => requireAiCredentials()).toThrow()
    })
  })
})
