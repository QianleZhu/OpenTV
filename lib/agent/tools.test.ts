import { describe, expect, it, vi } from "vitest"
import { buildAgentTools, type AgentToolDeps } from "./tools"
import { comicDramaSkill } from "./skills/comic-drama"

/// 最小假库 + 假触发器:工具层只做编排,真实副作用全部经注入面
function fakeDeps(over: Partial<AgentToolDeps> = {}): AgentToolDeps & {
  created: { contents: unknown[]; workflows: unknown[] }
} {
  const contents: Record<string, unknown>[] = []
  const workflows: Record<string, unknown>[] = []
  let seq = 0
  return {
    projectId: "p1",
    userId: "u1",
    skill: comicDramaSkill,
    created: { contents, workflows },
    triggerRun: vi.fn(async () => ({ ok: true as const, runId: "run-1" })),
    db: {
      contentObject: {
        async create(args: unknown) {
          const row = { id: `c${++seq}`, ...(args as { data: object }).data }
          contents.push(row)
          return { id: row.id as string }
        },
        async findFirst(args: unknown) {
          const where = (args as { where: { id: string } }).where
          return (contents.find((c) => c.id === where.id) as { id: string } | undefined) ?? null
        },
        async update(args: unknown) {
          const { where, data } = args as { where: { id: string }; data: object }
          const hit = contents.find((c) => c.id === where.id)!
          Object.assign(hit, data)
          return { id: where.id }
        },
      },
      workflowDefinition: {
        async create(args: unknown) {
          const row = { id: `w${++seq}`, ...(args as { data: object }).data }
          workflows.push(row)
          return { id: row.id as string, name: (row as unknown as { name: string }).name }
        },
      },
      workflowRun: {
        async findUnique() {
          return {
            id: "run-1", projectId: "p1", status: "succeeded", progress: 100, error: null,
            steps: [
              { nodeId: "g1_video", nodeType: "generate_video_reference", status: "succeeded", output: { video: { url: "https://oss.test/g1.mp4" } } },
            ],
          }
        },
      },
    } as unknown as AgentToolDeps["db"],
    ...over,
  }
}

const call = async (tools: Record<string, unknown>, name: string, input: unknown) => {
  const tool = tools[name] as { execute: (input: unknown, opts: unknown) => Promise<unknown> }
  return tool.execute(input, { toolCallId: "t1", messages: [] })
}

describe("agent tools", () => {
  it("exposes the v1 tools + 恒开的 read_skill_resource", () => {
    const tools = buildAgentTools(fakeDeps())
    expect(Object.keys(tools).sort()).toEqual([
      "build_workflow",
      "create_content",
      "instantiate_workflow_preset",
      "plan_todos",
      "read_run_results",
      "read_skill_resource",
      "run_workflow",
      "update_content",
    ])
  })

  it("read_skill_resource:命中技能包时恒开,按 id 取规范全文;未知 id 回可用清单", async () => {
    const tools = buildAgentTools(fakeDeps())
    const ok = (await call(tools, "read_skill_resource", { id: "lighting-spec" })) as {
      ok: boolean
      title: string
      content: string
    }
    expect(ok.ok).toBe(true)
    expect(ok.title).toBe("光影规范")
    expect(ok.content).toContain("冲击波")

    const miss = (await call(tools, "read_skill_resource", { id: "nope" })) as {
      ok: boolean
      available: string[]
    }
    expect(miss.ok).toBe(false)
    expect(miss.available).toContain("lighting-spec")
  })

  it("read_skill_resource:未命中技能包(skill=null)时不挂载", () => {
    const tools = buildAgentTools(fakeDeps({ skill: null }))
    expect(tools.read_skill_resource).toBeUndefined()
  })

  it("配置只留部分工具时 read_skill_resource 仍恒开(基础设施不受开关影响)", () => {
    const tools = buildAgentTools(fakeDeps({ enabledTools: ["plan_todos"] }))
    expect(Object.keys(tools).sort()).toEqual(["plan_todos", "read_skill_resource"])
  })

  it("create_content:模板不存在被拒;合法则按模板 schema 落库(kind=模板id)", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const bad = (await call(tools, "create_content", { templateId: "nope", name: "x", data: {} })) as { ok: boolean; error?: string }
    expect(bad.ok).toBe(false)
    expect(bad.error).toContain("模板")

    const good = (await call(tools, "create_content", {
      templateId: "comic_drama",
      name: "斗破测试",
      data: { 标题: "斗破" },
    })) as { ok: boolean; contentId: string }
    expect(good.ok).toBe(true)
    const row = deps.created.contents[0] as { kind: string; schema: unknown[] }
    expect(row.kind).toBe("comic_drama")
    expect(Array.isArray(row.schema)).toBe(true) // 模板 schema 快照进对象
  })

  it("instantiate_workflow_preset:参数过 zod、图过校验、内容 id 注入,落库返回节点数", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const out = (await call(tools, "instantiate_workflow_preset", {
      presetId: "comic_episode",
      contentId: "c-bound",
      params: { chapterIndex: 0, groupCount: 2 },
    })) as { ok: boolean; workflowId: string; nodeCount: number }
    expect(out.ok).toBe(true)
    expect(out.nodeCount).toBeGreaterThan(10)
    const row = deps.created.workflows[0] as { graph: { nodes: { config?: { contentObjectId?: string } }[] } }
    const bound = row.graph.nodes.filter((n) => n.config?.contentObjectId === "c-bound")
    expect(bound.length).toBeGreaterThan(0)

    const badParams = (await call(tools, "instantiate_workflow_preset", {
      presetId: "comic_episode",
      contentId: "c1",
      params: { chapterIndex: 0, groupCount: 0 },
    })) as { ok: boolean }
    expect(badParams.ok).toBe(false)
  })

  it("build_workflow:非法图返回错误清单供自愈,不落库;合法图落库", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const bad = (await call(tools, "build_workflow", {
      name: "坏图",
      graph: { nodes: [{ id: "n1", type: "teleport" }], edges: [] },
    })) as { ok: boolean; errors?: string[] }
    expect(bad.ok).toBe(false)
    expect(bad.errors?.some((e) => e.includes("teleport"))).toBe(true)
    expect(deps.created.workflows.length).toBe(0)

    const good = (await call(tools, "build_workflow", {
      name: "好图",
      graph: { nodes: [{ id: "s", type: "script" }, { id: "i", type: "generate_image" }], edges: [{ id: "e1", source: "s", sourcePort: "text", target: "i", targetPort: "prompt" }] },
    })) as { ok: boolean; workflowId: string }
    expect(good.ok).toBe(true)
    expect(deps.created.workflows.length).toBe(1)
  })

  it("run_workflow:走注入的 triggerRun(与手动运行同路径),失败原样转述", async () => {
    const deps = fakeDeps({
      triggerRun: vi.fn(async () => ({ ok: false as const, status: 422 as const, error: "素材未写回" })),
    })
    const tools = buildAgentTools(deps)
    const out = (await call(tools, "run_workflow", { workflowId: "w1" })) as { ok: boolean; error: string }
    expect(out.ok).toBe(false)
    expect(out.error).toContain("素材")
    expect(deps.triggerRun).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", workflowId: "w1", createdById: "u1" }),
    )
  })

  it("read_run_results:汇总运行状态与各步媒体产物 url", async () => {
    const tools = buildAgentTools(fakeDeps())
    const out = (await call(tools, "read_run_results", { runId: "run-1" })) as {
      ok: boolean
      status: string
      steps: { nodeId: string; media: string[] }[]
    }
    expect(out.ok).toBe(true)
    expect(out.status).toBe("succeeded")
    expect(out.steps[0].media).toContain("https://oss.test/g1.mp4")
  })

  it("plan_todos 回显清单(UI 渲染用)", async () => {
    const tools = buildAgentTools(fakeDeps())
    const out = (await call(tools, "plan_todos", {
      todos: [{ content: "写剧本", status: "in_progress" }, { content: "建工作流", status: "pending" }],
    })) as { ok: boolean; todos: unknown[] }
    expect(out.ok).toBe(true)
    expect(out.todos.length).toBe(2)
  })
})
