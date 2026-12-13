// 在本地 PostgreSQL 创建临时节目，验证并发初始化和原子版本更新。
import { randomUUID } from "node:crypto"
import { expect, it } from "vitest"
import { prisma } from "@/lib/db"
import { openEdit, readEdit, saveEdit } from "./edit-store"
import { createEpisode, saveEpisodeDoc, updateShow } from "./store"

const localDb = process.env.DATABASE_URL && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname)

it.runIf(process.env.RUN_EPISODE_EDIT_IT === "1" && !!localDb)("同一集只初始化一次；同版保存只有一方成功", async () => {
  const user = await prisma.user.create({ data: { name: "剪辑测试", email: `edit-${randomUUID()}@example.test` } })
  try {
    const org = await prisma.organization.create({ data: { name: "剪辑测试" } })
    try {
      const project = await prisma.project.create({
        data: { name: "剪辑测试", organizationId: org.id, createdById: user.id, kind: "workflow" },
      })
      const episode = await createEpisode(project.id)
      const [a, b] = await Promise.all([openEdit(project.id, episode.id), openEdit(project.id, episode.id)])
      expect(a).toEqual(b)
      expect(a?.revision).toBe(1)
      const aDoc = { ...a!.doc, tracks: a!.doc.tracks.slice(1) }
      const bDoc = { ...a!.doc, tracks: a!.doc.tracks.slice(0, -1) }
      const [first, second] = await Promise.all([
        saveEdit(project.id, episode.id, 1, aDoc),
        saveEdit(project.id, episode.id, 1, bDoc),
      ])
      expect([first.count, second.count].sort()).toEqual([0, 1])
      const saved = await readEdit(project.id, episode.id)
      expect(saved).toEqual({ revision: 2, doc: first.count ? aDoc : bDoc })
      await saveEpisodeDoc(project.id, episode.id, { ...episode.doc, scenes: [] }, null)
      await updateShow(project.id, { aspect: "1:1" })
      expect(await openEdit(project.id, episode.id)).toEqual(saved)
      expect(await openEdit("other-project", episode.id)).toBeNull()
    } finally {
      await prisma.organization.delete({ where: { id: org.id } })
    }
  } finally {
    await prisma.user.delete({ where: { id: user.id } })
  }
})
