import { controlTask } from "./store"
import { expect, it, vi } from "vitest"
import { prisma } from "@/lib/db"
import { startWorkers, closeQueues } from "@/lib/workflow/tasks/queue"
import { acceptStory, storyImpact } from "./story"
import { acceptTask } from "./store"
import { recoverCanvasTasks } from "./worker"

const provider = vi.hoisted(() => ({
  createImageTask: vi.fn().mockResolvedValue("vendor"),
  pollTask: vi.fn().mockResolvedValue(["https://example.org/new.png"]),
}))
vi.mock("@/lib/credentials/platform", () => ({ resolvePlatformCredentials: async () => ({ apiKey: "test" }) }))
vi.mock("@/lib/ai/providers/registry", () => ({ getConfiguredProvider: () => ({ gateway: () => provider }) }))

// 独立测试库和 Redis 前缀，供应商只走模拟接口。
it.runIf(process.env.RUN_CANVAS_WORKER === "1")("双击只提交一次，恢复轮次只轮询原单，改词后保留候选", async () => {
  vi.stubEnv("OSS_BUCKET", "")
  const actor = await prisma.user.create({ data: { name: "测试", email: crypto.randomUUID() + "@example.org" } })
  const org = await prisma.organization.create({ data: { name: "画布任务" } })
  const project = await prisma.project.create({ data: { name: "任务", createdById: actor.id, organizationId: org.id } })
  const projectId = project.id
  const node = { id: "a", type: "image", position: { x: 0, y: 0 }, data: { prompt: "晨光" } }
  const graph = { nodes: [node], edges: [] }
  await prisma.canvas.create({ data: { projectId, graph } })
  const workers = await startWorkers(async () => { throw new Error("画布消息误入工作流") })
  try {
    const request = { requestId: "one", type: "image" as const, nodeId: "a", params: { prompt: "晨光" } }
    const submit = () => acceptTask(projectId, actor.id, request)
    const [one, two] = await Promise.all([submit(), submit()])
    expect(one?.id).toBe(two?.id)
    expect(await acceptTask(projectId, actor.id, { ...request, params: { prompt: "换词" } })).toBeNull()
    await vi.waitFor(async () => expect((await submit())?.status).toBe("completed"), { timeout: 8000 })
    expect(provider.createImageTask).toHaveBeenCalledTimes(1)
    const saved = await prisma.canvas.findUniqueOrThrow({ where: { projectId } })
    expect(saved.graph).toMatchObject({ nodes: [{ data: { url: "https://example.org/new.png" } }] })
    // 构造 Worker 中断时已受理的真实数据库状态。
    const task = await prisma.canvasTask.findUniqueOrThrow({ where: { id: one!.id } })
    // 无订单号时禁止自动重提，也不能替别人解除占用。
    const unknown = await prisma.canvasTask.create({ data: {
      projectId, userId: actor.id, nodeId: "a", type: "image", requestId: "unknown",
      input: task.input!, stage: "submitting", status: "uncertain",
    } })
    expect(await controlTask(projectId, actor.id, unknown.id, "resume")).toBe(false)
    expect(await controlTask(projectId, "other", unknown.id, "release")).toBe(false)
    expect(await controlTask(projectId, actor.id, unknown.id, "release")).toBe(true)
    expect(await controlTask(projectId, actor.id, unknown.id, "release")).toBe(false)
    // 转存失败进入 dead_letter 时保留临时地址，恢复只补转存且不重新下单或轮询；因节点已有新图，结果保留为候选。
    const dead = await prisma.canvasTask.create({ data: {
      projectId, userId: actor.id, nodeId: "a", type: "image", requestId: "dead-upload",
      input: task.input!, stage: "uploading", status: "dead_letter", providerTaskId: "existing-upload",
      result: { tempUrl: "https://example.org/temp-upload.png" },
    } })
    expect(await controlTask(projectId, actor.id, dead.id, "resume")).toBe(true)
    await vi.waitFor(async () => expect(await prisma.canvasTask.findUnique({ where: { id: dead.id } }))
      .toMatchObject({ status: "candidate", result: { url: "https://example.org/temp-upload.png" } }), { timeout: 8000 })
    expect(provider.createImageTask).toHaveBeenCalledTimes(1)
    expect(provider.pollTask).toHaveBeenCalledTimes(1)
    const orphan = await prisma.canvasTask.create({ data: {
      projectId, userId: actor.id, nodeId: "a", type: "image", requestId: "orphan",
      input: task.input!, stage: "polling", status: "running", providerTaskId: "existing", heartbeatAt: new Date(0),
    } })
    node.data.prompt = "夜景"
    await prisma.canvas.update({ where: { projectId }, data: { graph } })
    await recoverCanvasTasks()
    await vi.waitFor(async () => expect(await prisma.canvasTask.findUnique({ where: { id: orphan.id } }))
      .toMatchObject({ status: "candidate", attempt: 2 }), { timeout: 8000 })
    expect(provider.createImageTask).toHaveBeenCalledTimes(1)
    expect(provider.pollTask).toHaveBeenLastCalledWith("existing", expect.anything())
    expect((await prisma.canvas.findUniqueOrThrow({ where: { projectId } })).graph).toEqual(graph)
    // 浏览器只发一次整组请求，后续十二镜由 Worker 独立领取和写回。
    const shots = Array.from({ length: 12 }, (_, i) => ({ id: String(i), imagePrompt: "镜头" + i }))
    await prisma.storyboard.create({ data: { projectId, nodeId: "script", story: "测试", shots, assets: [] } })
    const nodes = shots.map(s => ({ ...node, id: "n" + s.id, parentId: "group", data: { shotId: s.id, scriptNodeId: "script" } }))
    const group = { ...node, id: "group", type: "shotGroup", data: { scriptNodeId: "script" } }
    await prisma.canvas.update({ where: { projectId }, data: { graph: { nodes: [group, ...nodes], edges: [] } } })
    const batch = { type: "storyboard" as const, nodeId: group.id, requestId: "group", params: { targets: nodes.map(n => n.id) } }
    const parent = await acceptStory(projectId, actor.id, batch)
    expect((await acceptStory(projectId, actor.id, batch))?.id).toBe(parent?.id)
    await vi.waitFor(async () => {
      expect(await prisma.canvasTask.count({ where: { parentTaskId: parent!.id, status: "completed" } })).toBe(12)
    }, { timeout: 6000 })
    const story = await prisma.storyboard.findFirstOrThrow({ where: { projectId } })
    expect(story.shots).toEqual(shots.map(s => ({ ...s, frameUrl: "https://example.org/new.png" })))
    expect(await storyImpact(projectId, group.id)).toEqual([])
    const revised = (story.shots as typeof shots).map((s, i) =>
      i === 2 ? { ...s, imagePrompt: "夕阳" } : i === 3 ? { ...s, imagePrompt: "" } : s)
    await prisma.storyboard.update({ where: { id: story.id }, data: { shots: revised } })
    expect(await storyImpact(projectId, group.id)).toMatchObject([
      { number: 3, reason: "提示词" },
      { number: 4, missing: true },
    ])
    await expect(acceptStory(projectId, actor.id, { ...batch, requestId: "missing-shot",
      params: { changedOnly: true, targets: [nodes[3].id] } })).rejects.toThrow("缺少提示词")
    expect(provider.createImageTask).toHaveBeenCalledTimes(13)
    const rerun = await acceptStory(projectId, actor.id, { ...batch, requestId: "rerun",
      params: { changedOnly: true, targets: [nodes[2].id] } })
    await vi.waitFor(async () => expect(await prisma.canvasTask.count({
      where: { parentTaskId: rerun!.id, status: "completed" },
    })).toBe(1))
    expect(provider.createImageTask).toHaveBeenCalledTimes(14)
  } finally {
    await Promise.all(workers.map(worker => worker.close()))
    await closeQueues()
    await prisma.project.delete({ where: { id: projectId } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
    vi.unstubAllEnvs()
  }
}, 25000)
