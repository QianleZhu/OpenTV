import { describe, expect, it } from "vitest"
import {
  appendMessage,
  createSession,
  deleteSession,
  getOrCreateDefaultSession,
  listMessages,
  type ChatStoreDatabase,
} from "./store"

/// 内存假库:行为对齐用到的最小 prisma 面
function fakeDb() {
  const sessions: { id: string; projectId: string; title: string; skillId: string | null; updatedAt: Date }[] = []
  const messages: { id: string; sessionId: string; role: string; content: string; parts: unknown; createdAt: Date }[] = []
  let seq = 0
  const db: ChatStoreDatabase = {
    chatSession: {
      async findFirst(args) {
        const where = (args as { where: { projectId: string; id?: string } }).where
        const hit = where.id
          ? sessions.find((s) => s.id === where.id && s.projectId === where.projectId)
          : sessions
              .filter((s) => s.projectId === where.projectId)
              .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0]
        return hit ? { id: hit.id, title: hit.title, skillId: hit.skillId } : null
      },
      async findMany(args) {
        const where = (args as { where: { projectId: string } }).where
        return sessions
          .filter((s) => s.projectId === where.projectId)
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
          .map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt }))
      },
      async create(args) {
        const data = (args as { data: { projectId: string; createdById: string; title?: string } }).data
        const row = { id: `s${++seq}`, projectId: data.projectId, title: data.title ?? "默认会话", skillId: null, updatedAt: new Date(Date.now() + seq) }
        sessions.push(row)
        return { id: row.id, title: row.title, skillId: row.skillId }
      },
      async update(args) {
        const { where, data } = args as { where: { id: string }; data: { title?: string; skillId?: string } }
        const hit = sessions.find((s) => s.id === where.id)!
        if (data && typeof data.title === "string") hit.title = data.title
        if (data && typeof data.skillId === "string") hit.skillId = data.skillId
        if (!data || data.skillId === undefined) hit.updatedAt = new Date(Date.now() + ++seq) // 顶新;锁定技能包不算活跃
        return { id: hit.id }
      },
      async delete(args) {
        const { where } = args as { where: { id: string } }
        const i = sessions.findIndex((s) => s.id === where.id)
        if (i >= 0) sessions.splice(i, 1)
        for (let j = messages.length - 1; j >= 0; j--)
          if (messages[j].sessionId === where.id) messages.splice(j, 1)
        return { id: where.id }
      },
    },
    chatMessage: {
      async create(args) {
        const data = (args as { data: { sessionId: string; role: string; content: string; parts?: unknown } }).data
        const row = { id: `m${++seq}`, sessionId: data.sessionId, role: data.role, content: data.content, parts: data.parts ?? null, createdAt: new Date(Date.now() + seq) }
        messages.push(row)
        return { id: row.id }
      },
      async findMany(args) {
        const where = (args as { where: { sessionId: string } }).where
        return messages
          .filter((m) => m.sessionId === where.sessionId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map(({ id, role, content, parts, createdAt }) => ({ id, role, content, parts, createdAt }))
      },
    },
  }
  return db
}

describe("chat store", () => {
  it("creates the default session once and reuses it afterwards", async () => {
    const db = fakeDb()
    const first = await getOrCreateDefaultSession("p1", "u1", db)
    const second = await getOrCreateDefaultSession("p1", "u1", db)
    expect(second.id).toBe(first.id)
    // 另一个项目各自独立
    const other = await getOrCreateDefaultSession("p2", "u1", db)
    expect(other.id).not.toBe(first.id)
  })

  it("createSession starts a fresh conversation that becomes the default", async () => {
    const db = fakeDb()
    const first = await getOrCreateDefaultSession("p1", "u1", db)
    const fresh = await createSession("p1", "u1", db)
    expect(fresh.id).not.toBe(first.id)
    // 新会话成为最新 → 默认会话指向它(GET/POST 都落到新对话)
    const now = await getOrCreateDefaultSession("p1", "u1", db)
    expect(now.id).toBe(fresh.id)
  })

  it("appends messages and lists them in order", async () => {
    const db = fakeDb()
    const session = await getOrCreateDefaultSession("p1", "u1", db)
    await appendMessage({ sessionId: session.id, role: "user", content: "做一集斗破" }, db)
    await appendMessage(
      { sessionId: session.id, role: "assistant", content: "好的", parts: [{ type: "text", text: "好的" }] },
      db,
    )
    const history = await listMessages(session.id, db)
    expect(history.map((m) => m.role)).toEqual(["user", "assistant"])
    expect(history[1].parts).toEqual([{ type: "text", text: "好的" }])
  })

  it("deleteSession:校验归属后硬删,消息随之删除;不属于该项目返回 null", async () => {
    const db = fakeDb()
    const s = await createSession("p1", "u1", db)
    await appendMessage({ sessionId: s.id, role: "user", content: "hi" }, db)
    const gone = await deleteSession(s.id, "p1", db)
    expect(gone?.id).toBe(s.id)
    expect(await listMessages(s.id, db)).toEqual([]) // 消息级联删除
    // 另一个项目的会话不能被本项目删
    const s2 = await createSession("p2", "u1", db)
    expect(await deleteSession(s2.id, "p1", db)).toBeNull()
  })
})
