import { beforeEach, expect, it, vi } from "vitest"
import { patchShot } from "./store"

const db = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn() }))
vi.mock("@/lib/db", () => ({ prisma: { storyboard: db } }))
vi.mock("./storyboard", () => ({ generateStoryboard: vi.fn() }))

// 首次条件更新落败，下一次读取能看到竞争方提交的结果。
beforeEach(() => {
  vi.resetAllMocks()
  db.findUnique.mockResolvedValueOnce({ id: "s", updatedAt: new Date(1), shots: [{ id: "1" }, { id: "2" }] })
  db.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValue({ count: 1 })
})

it("重放单镜修改时保留另一镜和同镜不同字段", async () => {
  const shots = [{ id: "1", videoPrompt: "移动" }, { id: "2", imagePrompt: "远景" }]
  db.findUnique.mockResolvedValue({ id: "s", updatedAt: new Date(2), shots })
  await patchShot("p", "n", "1", { imagePrompt: "近景" })
  expect(db.updateMany.mock.calls[1][0]).toMatchObject({
    where: { id: "s", updatedAt: new Date(2) },
    data: { shots: [{ ...shots[0], imagePrompt: "近景" }, shots[1]] },
  })
})

it.each([[{ id: "1", imagePrompt: "新词" }], [null]])("目标变化或删除时停止重放 %o", async item => {
  db.findUnique.mockResolvedValue({ shots: item ? [item] : [] })
  await expect(patchShot("p", "n", "1", { imagePrompt: "近景" })).rejects.toMatchObject({ latest: item })
  expect(db.updateMany).toHaveBeenCalledTimes(1)
})
