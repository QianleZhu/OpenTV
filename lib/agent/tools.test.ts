import { describe, expect, it, vi } from "vitest"
import { buildAgentTools, type AgentToolDeps } from "./tools"
import { comicDramaSkill } from "./skills/comic-drama"
import { productPromoSkill } from "./skills/product-promo"
import { filmSkill } from "./skills/film"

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
        async findFirst(args: unknown) {
          const where = (args as { where: { id: string; projectId?: string } }).where
          const hit = workflows.find(
            (w) => w.id === where.id && (where.projectId === undefined || w.projectId === where.projectId),
          )
          return hit ? { id: hit.id as string, name: hit.name as string, graph: hit.graph } : null
        },
        async update(args: unknown) {
          const { where, data } = args as { where: { id: string }; data: object }
          const hit = workflows.find((w) => w.id === where.id)
          if (hit) Object.assign(hit, data)
          return { id: where.id }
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
      "instantiate_workflow_preset",
      "plan_todos",
      "read_content",
      "read_node_spec",
      "read_run_results",
      "read_skill_resource",
      "read_workflow",
      "run_workflow",
      "update_workflow",
      "upsert_content",
    ])
  })

  it("read_node_spec:不传参列全部节点;传 types 返回端口/配置详情", async () => {
    const tools = buildAgentTools(fakeDeps())
    const list = (await call(tools, "read_node_spec", {})) as { ok: boolean; index?: string }
    expect(list.ok).toBe(true)
    expect(list.index).toContain("generate_video_reference")
    const spec = (await call(tools, "read_node_spec", { types: ["compose"] })) as {
      ok: boolean
      nodes?: { type: string; spec: string }[]
    }
    expect(spec.nodes?.[0].type).toBe("compose")
    expect(spec.nodes?.[0].spec).toContain("videos")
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
    expect(Object.keys(tools).sort()).toEqual(["plan_todos", "read_node_spec", "read_skill_resource"])
  })

  it("upsert_content:无 id 按当前 TYPE schema 新建;有 id 原地更新;发明字段被拒;无 TYPE 新建被拒", async () => {
    const deps = fakeDeps() // skill = comic_drama → 固定 comic_drama 模板
    const tools = buildAgentTools(deps)

    // 新建(无 contentId):空 data(字段全可选)→ 按 comic_drama schema 落库,kind=模板id,schema 快照进对象
    const good = (await call(tools, "upsert_content", { name: "斗破测试", data: {} })) as {
      ok: boolean
      contentId: string
      created?: boolean
    }
    expect(good.ok).toBe(true)
    expect(good.created).toBe(true)
    const row = deps.created.contents[0] as { kind: string; schema: unknown[] }
    expect(row.kind).toBe("comic_drama")
    expect(Array.isArray(row.schema)).toBe(true)

    // 更新(传 contentId):按该对象自己的 schema 校验后原地改 data,不新建
    const upd = (await call(tools, "upsert_content", { contentId: good.contentId, data: {} })) as {
      ok: boolean
      updated?: boolean
    }
    expect(upd.ok).toBe(true)
    expect(upd.updated).toBe(true)
    expect(deps.created.contents.length).toBe(1) // 仍只有一条,没有新建

    // 更新不存在的 id → 拒
    const nope = (await call(tools, "upsert_content", { contentId: "nope", data: {} })) as { ok: boolean }
    expect(nope.ok).toBe(false)

    // 新建时发明未声明字段 → 被 schema 严格校验拒
    const bad = (await call(tools, "upsert_content", {
      name: "x",
      data: { __不存在的字段__: 1 },
    })) as { ok: boolean }
    expect(bad.ok).toBe(false)

    // 无 TYPE 且是新建(无 contentId)→ 拒
    const noType = buildAgentTools(fakeDeps({ skill: null }))
    const r = (await call(noType, "upsert_content", { name: "x", data: {} })) as { ok: boolean }
    expect(r.ok).toBe(false)
  })

  it("upsert_content:分批更新增量合并——没填/传 null 的字段保原值,生产写回媒体不被顶掉,数组按下标合并", async () => {
    const deps = fakeDeps({ skill: filmSkill }) // film 模板:含嵌套对象数组 + 生产写回的媒体字段
    const tools = buildAgentTools(deps)

    // 建内容:第一批只写片名 + 一个角色(name)
    const made = (await call(tools, "upsert_content", {
      name: "深渊",
      data: { title: "深渊之握", characters: [{ name: "巡岸者号" }] },
    })) as { ok: boolean; contentId: string }
    expect(made.ok).toBe(true)
    const id = made.contentId

    // 模拟生产写回:给该对象补上 finalVideo 媒体(库里已存在的、Agent 不该顶掉的值)
    const row = deps.created.contents.find((c) => (c as { id: string }).id === id) as { data: Record<string, unknown> }
    row.data.finalVideo = { url: "https://oss.test/final.mp4" }

    // 第二批:补 logline + 给已有角色补 form(深层合并),但**不带** title / characters[0].name / finalVideo
    await call(tools, "upsert_content", {
      contentId: id,
      data: { logline: "机甲觉醒", characters: [{ form: "重型机甲" }] },
    })

    const after = (await call(tools, "read_content", { contentId: id })) as {
      data: { title?: string; logline?: string; characters: { name?: string; form?: string }[]; finalVideo?: { url: string } }
    }
    expect(after.data.title).toBe("深渊之握") // 没填 → 保原值,没被清空
    expect(after.data.logline).toBe("机甲觉醒") // 新增
    expect(after.data.characters[0].name).toBe("巡岸者号") // 深层:同一角色的旧字段留存
    expect(after.data.characters[0].form).toBe("重型机甲") // 深层:补上的新字段
    expect(after.data.finalVideo?.url).toBe("https://oss.test/final.mp4") // 生产写回的媒体未被顶掉

    // 第三批:显式传 null 也不清空(本批未填 ≠ 要清空)
    await call(tools, "upsert_content", { contentId: id, data: { title: null } })
    const after3 = (await call(tools, "read_content", { contentId: id })) as { data: { title?: string } }
    expect(after3.data.title).toBe("深渊之握")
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

  it("instantiate_workflow_preset:不传 params 时按内容自动推导(角色→参考图槽,不再退回默认『主角』)", async () => {
    const deps = fakeDeps({ skill: filmSkill })
    const tools = buildAgentTools(deps)
    // 建一份 2 角色 + 1 分镜组的微电影内容
    const made = (await call(tools, "upsert_content", {
      name: "深渊之握",
      data: { characters: [{ name: "铁锚哨兵" }, { name: "渊蜓" }], shotGroups: [{ section: "G1" }] },
    })) as { contentId: string }
    // 不传 params → 应从内容推导 entities=["铁锚哨兵","渊蜓"]、groupCount=1
    const out = (await call(tools, "instantiate_workflow_preset", {
      presetId: "film_production",
      contentId: made.contentId,
    })) as { ok: boolean; params?: { entities?: string[]; groupCount?: number } }
    expect(out.ok).toBe(true)
    expect(out.params?.entities).toEqual(["铁锚哨兵", "渊蜓"])
    expect(out.params?.groupCount).toBe(1)
    // 落库图里参考图槽按角色生成(每个角色一个 asset_image,label=名字)→ @图片1/@图片2 才对得上
    const graph = (deps.created.workflows[0] as {
      graph: { nodes: { type: string; config?: { label?: string } }[] }
    }).graph
    const labels = graph.nodes.filter((n) => n.type === "asset_image").map((n) => n.config?.label)
    expect(labels).toEqual(["铁锚哨兵", "渊蜓"])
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
    // config 默认值按节点目录自动补齐(修复:Agent 漏填参数也能跑)
    const stored = deps.created.workflows[0] as {
      graph: { nodes: { id: string; config?: Record<string, unknown> }[] }
    }
    expect(stored.graph.nodes.find((n) => n.id === "i")?.config?.model).toBe("gpt-image-2")
  })

  it("build_workflow:必填输入未连线(生图无 prompt 源)→ 拒绝并提示,不落库", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const out = (await call(tools, "build_workflow", {
      name: "缺prompt",
      graph: { nodes: [{ id: "i", type: "generate_image" }], edges: [] },
    })) as { ok: boolean; errors?: string[] }
    expect(out.ok).toBe(false)
    expect(out.errors?.some((e) => e.includes("prompt"))).toBe(true)
    expect(deps.created.workflows.length).toBe(0)
  })

  it("build_workflow:提示词模板变量取不到(缺 input. 前缀)→ 拒绝,不落库", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const out = (await call(tools, "build_workflow", {
      name: "坏模板",
      graph: {
        nodes: [
          { id: "a", type: "agent", config: { userPrompt: "画面:{{画面描述}}" } },
          { id: "i", type: "generate_image" },
        ],
        edges: [{ id: "e1", source: "a", sourcePort: "text", target: "i", targetPort: "prompt" }],
      },
    })) as { ok: boolean; errors?: string[] }
    expect(out.ok).toBe(false)
    expect(out.errors?.some((e) => e.includes("画面描述"))).toBe(true)
    expect(deps.created.workflows.length).toBe(0)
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

  it("read_content:读回内容对象 data;不存在则拒", async () => {
    const deps = fakeDeps({ skill: productPromoSkill }) // TYPE=产品宣传片 → 固定 product_promo 模板
    const tools = buildAgentTools(deps)
    await call(tools, "upsert_content", {
      name: "耳机片",
      data: { 产品名: "降噪耳机" },
    })
    const id = (deps.created.contents[0] as { id: string }).id
    const out = (await call(tools, "read_content", { contentId: id })) as {
      ok: boolean
      data: Record<string, unknown>
    }
    expect(out.ok).toBe(true)
    expect(out.data.产品名).toBe("降噪耳机")
    expect(((await call(tools, "read_content", { contentId: "nope" })) as { ok: boolean }).ok).toBe(false)
  })

  it("read_workflow:读回节点/连线,标出悬空必填输入(prompt 已连则为空)", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const built = (await call(tools, "build_workflow", {
      name: "读测",
      graph: {
        nodes: [{ id: "s", type: "script" }, { id: "i", type: "generate_image" }],
        edges: [{ id: "e1", source: "s", sourcePort: "text", target: "i", targetPort: "prompt" }],
      },
    })) as { workflowId: string }
    const out = (await call(tools, "read_workflow", { workflowId: built.workflowId })) as {
      ok: boolean
      nodes: { id: string; type: string }[]
      edges: unknown[]
      danglingRequiredInputs: string[]
    }
    expect(out.ok).toBe(true)
    expect(out.nodes.map((n) => n.type).sort()).toEqual(["generate_image", "script"])
    expect(out.edges.length).toBe(1)
    expect(out.danglingRequiredInputs).toEqual([])
    expect(((await call(tools, "read_workflow", { workflowId: "nope" })) as { ok: boolean }).ok).toBe(false)
  })

  it("update_workflow:原地改图(补默认+校验+必填);非法/越权则拒", async () => {
    const deps = fakeDeps()
    const tools = buildAgentTools(deps)
    const built = (await call(tools, "build_workflow", {
      name: "改测",
      graph: {
        nodes: [{ id: "s", type: "script" }, { id: "i", type: "generate_image" }],
        edges: [{ id: "e1", source: "s", sourcePort: "text", target: "i", targetPort: "prompt" }],
      },
    })) as { workflowId: string }

    const ok = (await call(tools, "update_workflow", {
      workflowId: built.workflowId,
      graph: {
        nodes: [{ id: "s", type: "script" }, { id: "i", type: "generate_image", config: { size: "16:9" } }],
        edges: [{ id: "e1", source: "s", sourcePort: "text", target: "i", targetPort: "prompt" }],
      },
    })) as { ok: boolean }
    expect(ok.ok).toBe(true)
    const stored = deps.created.workflows.find((w) => (w as { id: string }).id === built.workflowId) as {
      graph: { nodes: { id: string; config?: { size?: string } }[] }
    }
    expect(stored.graph.nodes.find((n) => n.id === "i")?.config?.size).toBe("16:9")

    // 必填悬空 → 拒(不落库改动)
    const bad = (await call(tools, "update_workflow", {
      workflowId: built.workflowId,
      graph: { nodes: [{ id: "i", type: "generate_image" }], edges: [] },
    })) as { ok: boolean }
    expect(bad.ok).toBe(false)

    // 越权(非本项目)→ 拒
    const notOwned = (await call(tools, "update_workflow", {
      workflowId: "nope",
      graph: { nodes: [], edges: [] },
    })) as { ok: boolean }
    expect(notOwned.ok).toBe(false)
  })
})
