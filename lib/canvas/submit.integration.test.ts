// 仅在隔离 PostgreSQL 上显式启用，真实连接验证事务与跨请求竞争。
import { expect, it } from "vitest"
import { prisma } from "@/lib/db"
import { patchShot } from "@/lib/script/store"
import { submitBatch } from "./submit"

it.runIf(process.env.RUN_CANVAS_DB === "1")("并发写入只接受同版本的一批，旧回执与分镜均可恢复", async () => {
  const actor = await prisma.user.create({ data: { name: "测试", email: crypto.randomUUID() + "@example.org" } })
  const org = await prisma.organization.create({ data: { name: "隔离测试" } })
  const project = await prisma.project.create({ data: { name: "测试", organizationId: org.id, createdById: actor.id } })
  const projectId = project.id
  try {
    // 同一基线的两个独立事务只有一个能成功。
    const submit = (batchId: string, baseVersion: string | null) => submitBatch(projectId, actor.id, {
      batchId, baseVersion, nodes: { upsert: [{ id: batchId, position: { x: 0, y: 0 }, data: {} }], remove: [] },
      edges: { upsert: [], remove: [] },
    })
    const first = await Promise.all([submit("a", null), submit("b", null)])
    expect(first.map(r => r.status).sort()).toEqual([200, 409])
    const id = first[0].status === 200 ? "a" : "b"
    const version = (await prisma.canvas.findUniqueOrThrow({ where: { projectId } })).updatedAt.toISOString()
    expect((await submit("c", version)).status).toBe(200)
    expect(await submit(id, null)).toMatchObject({ status: 200, body: { version, latestVersion: expect.any(String) } })
    expect(await prisma.canvasCommandReceipt.count({ where: { projectId } })).toBe(2)

    const row = await prisma.storyboard.create({ data: { projectId, nodeId: "s", story: "", shots: [{ id: "1" }, { id: "2" }] } })
    await Promise.all(["1", "2"].map(id => patchShot(projectId, "s", id, { imagePrompt: id })))
    expect((await prisma.storyboard.findUniqueOrThrow({ where: { id: row.id } })).shots)
      .toEqual([{ id: "1", imagePrompt: "1" }, { id: "2", imagePrompt: "2" }])
  } finally {
    await prisma.project.delete({ where: { id: projectId } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
  }
})
