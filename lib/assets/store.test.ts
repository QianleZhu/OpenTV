import { describe, expect, it, vi } from "vitest"
import { createUploadedAsset, deleteAsset, listWorkspaceMedia, type AssetStoreDatabase } from "./store"

function fakeDb() {
  const rows: Record<string, unknown>[] = []
  let seq = 0
  const db: AssetStoreDatabase = {
    asset: {
      async findMany() {
        return []
      },
      async findFirst(args) {
        const where = (args as { where: { id: string; projectId: string } }).where
        const hit = rows.find(
          (r) => r.id === where.id && r.projectId === where.projectId && r.deletedAt == null,
        )
        return hit ? ({ id: hit.id } as { id: string }) : null
      },
      async create(args) {
        const data = (args as { data: Record<string, unknown> }).data
        const row = { id: `a${++seq}`, deletedAt: null, ...data }
        rows.push(row)
        return { id: row.id as string }
      },
      async update(args) {
        const { where, data } = args as { where: { id: string }; data: Record<string, unknown> }
        const hit = rows.find((r) => r.id === where.id)!
        Object.assign(hit, data)
        return { id: where.id }
      },
    },
  }
  return { db, rows }
}

describe("createUploadedAsset", () => {
  it("落一条 source=upload 的资产,带 kind/url/storageKey/mime/size", async () => {
    const { db, rows } = fakeDb()
    const out = await createUploadedAsset(
      {
        projectId: "p1",
        createdById: "u1",
        kind: "video",
        url: "https://oss/x.mp4",
        storageKey: "projects/p1/assets/upload/x.mp4",
        mimeType: "video/mp4",
        sizeBytes: 12345,
      },
      db,
    )
    expect(out.id).toBe("a1")
    const row = rows[0]
    expect(row.source).toBe("upload")
    expect(row.kind).toBe("video")
    expect(row.url).toBe("https://oss/x.mp4")
    expect(row.storageKey).toBe("projects/p1/assets/upload/x.mp4")
    expect(row.mimeType).toBe("video/mp4")
    expect(row.sizeBytes).toBe(12345)
  })

  it("mime/size 缺省 → null", async () => {
    const { db, rows } = fakeDb()
    await createUploadedAsset(
      { projectId: "p1", createdById: "u1", kind: "image", url: "u", storageKey: "k" },
      db,
    )
    expect(rows[0].mimeType).toBeNull()
    expect(rows[0].sizeBytes).toBeNull()
  })

  it("上传后可按项目软删;跨项目删不动", async () => {
    const { db } = fakeDb()
    const a = await createUploadedAsset(
      { projectId: "p1", createdById: "u1", kind: "audio", url: "u", storageKey: "k" },
      db,
    )
    expect(await deleteAsset({ projectId: "other", id: a.id }, db, new Date())).toBeNull()
    expect((await deleteAsset({ projectId: "p1", id: a.id }, db, new Date()))?.id).toBe(a.id)
  })
})

it("工作区素材筛选限定组织及未删除的媒体项目", async () => {
  const { db } = fakeDb()
  const findMany = vi.spyOn(db.asset, "findMany")
  await listWorkspaceMedia("org1", db)
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: {
      kind: { in: ["image", "video", "audio"] },
      project: { organizationId: "org1", deletedAt: null },
      deletedAt: null,
    },
  }))
})
