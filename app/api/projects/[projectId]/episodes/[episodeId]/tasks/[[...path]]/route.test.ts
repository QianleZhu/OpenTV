// 订阅后的首次快照和按编号回查使用同一份已保存的结果。
import { expect, it, vi } from "vitest"
import { GET } from "./route"

vi.mock("@/lib/projects/access", () => ({ requireProjectAccess: async () => ({ ok: true, session: { user: { id: "u" } } }) }))
vi.mock("@/lib/workflow/tasks/queue", () => {
  const row = { id: "t", projectId: "p", episodeId: "e", userId: "u", updatedAt: new Date(), type: "audio", status: "completed", result: { url: "clip.mp3" } }
  return { tasks: {
    findMany: async () => [row],
    findFirst: async ({ where }: { where: Record<string, string> }) =>
      Object.entries(where).every(([key, value]) => row[key as keyof typeof row] === value) ? row : null,
  } }
})

// 构造当前集或其他项目的回查请求。
function read(path: string, projectId = "p") {
  return GET(new Request("http://localhost/tasks/" + path), { params: Promise.resolve({ projectId, episodeId: "e", path: [path] }) })
}

it("断线重连后首条事件包含真实结果，跨项目回查返回 404", async () => {
  const response = await read("events")
  const reader = response.body!.getReader()
  const text = new TextDecoder().decode((await reader.read()).value)
  void reader.cancel()
  const event = JSON.parse(text.slice(6))
  expect(event.type).toBe("task.completed")
  expect(event.result).toEqual((await (await read(event.taskId)).json()).result)
  expect((await read("t", "other")).status).toBe(404)
})
