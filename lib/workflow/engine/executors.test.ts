import { describe, expect, it } from "vitest"
import { executeNodeStub } from "./executors"

const ctx = (over: Partial<Parameters<typeof executeNodeStub>[1]> = {}) => ({
  inputs: {},
  config: {},
  inputParams: {},
  ...over,
})

describe("executeNodeStub", () => {
  it("inspiration_input builds a spec from inputParams", async () => {
    const out = await executeNodeStub(
      "inspiration_input",
      ctx({ inputParams: { topic: "赤壁之战" } }),
    )
    expect(out.spec).toMatchObject({ topic: "赤壁之战" })
  })

  it("script writes copy that carries the topic through", async () => {
    const out = await executeNodeStub(
      "script",
      ctx({ inputs: { spec: { topic: "赤壁之战" } } }),
    )
    expect(typeof out.text).toBe("string")
    expect(out.text as string).toContain("赤壁之战")
  })

  it("generate_video emits both video and cover ports", async () => {
    const out = await executeNodeStub("generate_video", ctx())
    expect(out.video).toBeDefined()
    expect(out.cover).toBeDefined()
  })

  it("interface fails loudly without a url (demo failure hook)", async () => {
    await expect(executeNodeStub("interface", ctx())).rejects.toThrow(
      "接口地址",
    )
  })

  it("interface succeeds when url is configured", async () => {
    const out = await executeNodeStub(
      "interface",
      ctx({ config: { url: "https://api.test/data" } }),
    )
    expect(out.data).toMatchObject({ url: "https://api.test/data" })
  })

  it("throws for an unknown node type", async () => {
    await expect(executeNodeStub("teleport", ctx())).rejects.toThrow()
  })
})
