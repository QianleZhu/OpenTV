import { describe, expect, it, vi } from "vitest"
import { AGENT_TOOL_OPTIONS, AGENT_TOOLS, pickAgentTools } from "./agent-tools"

describe("agent tool registry", () => {
  it("every tool has description and executable body", () => {
    for (const [name, tool] of Object.entries(AGENT_TOOLS)) {
      expect(name.length).toBeGreaterThan(0)
      expect(tool.description?.length ?? 0).toBeGreaterThan(0)
      expect(typeof tool.execute).toBe("function")
    }
  })

  it("exposes options for the node config multiselect", () => {
    const values = AGENT_TOOL_OPTIONS.map((o) => o.value)
    expect(values).toContain("http_request")
    expect(values).toContain("current_time")
  })

  it("picks only the requested tools and ignores unknown names", () => {
    const picked = pickAgentTools(["http_request", "not_a_tool"])
    expect(Object.keys(picked)).toEqual(["http_request"])
  })
})

describe("http_request tool", () => {
  it("fetches the url and returns json", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ price: 42 }),
        text: async () => JSON.stringify({ price: 42 }),
      })),
    )
    try {
      const result = await AGENT_TOOLS.http_request.execute!(
        { url: "https://api.test/price", method: "GET" },
        { toolCallId: "t1", messages: [], context: {} } as never,
      )
      expect(result).toMatchObject({ status: 200 })
      expect(JSON.stringify(result)).toContain("42")
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("current_time tool", () => {
  it("returns an ISO timestamp", async () => {
    const result = (await AGENT_TOOLS.current_time.execute!(
      {},
      { toolCallId: "t2", messages: [], context: {} } as never,
    )) as { iso: string }
    expect(new Date(result.iso).getTime()).toBeGreaterThan(0)
  })
})
