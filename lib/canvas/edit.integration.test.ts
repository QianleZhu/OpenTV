import { expect, it, vi } from "vitest"
import { prisma } from "@/lib/db"
import { PUT, GET } from "@/app/api/projects/[projectId]/canvas/edits/[nodeId]/route"
import { POST } from "@/app/api/projects/[projectId]/canvas/edits/[nodeId]/exports/route"
import { runNextEpisodeExport } from "@/lib/workflow/export-worker"
import { assemble } from "./edit"
import { editDuration } from "@/lib/workflow/edit-schema"

vi.mock("@/lib/projects/access", () => ({ requireProjectAccess: async () => ({ ok: true, project: { kind: "canvas" } }) }))

// 使用隔离库真实领取任务，只替代渲染上传和登录会话。
it.runIf(process.env.RUN_CANVAS_DB === "1")("导出快照固定，旧窗口写入拒绝，重开读取最新稿", async () => {
  vi.stubEnv("OSS_CDN_URL", "https://media.example.org")
  const actor = await prisma.user.create({ data: { name: "测试", email: crypto.randomUUID() + "@example.org" } })
  const org = await prisma.organization.create({ data: { name: "剪辑" } })
  const project = await prisma.project.create({ data: { name: "剪辑", createdById: actor.id, organizationId: org.id } })
  const ctx = { params: Promise.resolve({ projectId: project.id, nodeId: "film" }) }
  const request = (version: number, frames: number) => new Request("http://localhost", {
    method: "PUT", body: JSON.stringify({ version, doc: assemble([
      { name: "01", originId: "a", frames, aspect: "16:9", url: "https://media.example.org/video.mp4" },
    ]) }),
  })
  try {
    expect((await PUT(request(0, 570), ctx)).status).toBe(200)
    const job = await (await POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ version: 1 }) }), ctx)).json()
    expect((await PUT(request(1, 510), ctx)).status).toBe(200)
    expect((await PUT(request(1, 400), ctx)).status).toBe(409)
    const current = await (await GET(new Request("http://localhost"), ctx)).json()
    expect(editDuration(current.doc)).toBe(510)
    const render = vi.fn(async (projectId, doc) => {
      expect(projectId).toBe(project.id)
      expect(editDuration(doc)).toBe(570)
      return { storageKey: "video", url: "private" }
    })
    await runNextEpisodeExport(render)
    expect(render).toHaveBeenCalledTimes(1)
    expect(await prisma.episodeExportJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "completed", revision: 1 })
  } finally {
    vi.unstubAllEnvs()
    await prisma.project.delete({ where: { id: project.id } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
  }
})
