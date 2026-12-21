import { expect, it, vi } from "vitest"
import { createEvolinkClient } from "@/lib/ai/evolink"
import { withBilling } from "./billed-gateway"

const refund = vi.hoisted(() => vi.fn().mockResolvedValue(true))
vi.mock("./store", () => ({ refundByTaskId: refund }))
vi.mock("./context", () => ({ currentBilling: () => ({}) }))

// 真实轮询与计费装饰器共用供应商响应，区分查询超时和明确失败。
it.each([["processing", 0], ["failed", 1]] as const)("供应商状态 %s 时退款 %i 次", async (status, count) => {
  refund.mockClear()
  const gateway = withBilling(createEvolinkClient({
    apiKey: "test", baseUrl: "https://test.invalid", chatModel: "test", chatBaseUrl: "https://test.invalid",
    pollIntervalMs: 0,
    fetchImpl: async () => Response.json({ id: "task", status, error: { message: "任务失败" } }),
  }))
  await expect(gateway.pollTask("task", { timeoutMs: 1 })).rejects.toThrow(status === "failed" ? "任务失败" : "超时")
  expect(refund).toHaveBeenCalledTimes(count)
})
