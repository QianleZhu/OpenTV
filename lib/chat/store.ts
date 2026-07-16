// 聊天数据访问:规划 Agent 的会话与消息。
// v1 每项目一个默认会话(取最新,没有则建)。生产传 prisma,测试注入假库。

export type ChatSessionSummary = { id: string; title: string }

export type ChatMessageRow = {
  id: string
  role: string
  content: string
  parts: unknown
  createdAt: Date
}

export type ChatStoreDatabase = {
  chatSession: {
    findFirst(args: unknown): Promise<ChatSessionSummary | null>
    create(args: unknown): Promise<ChatSessionSummary>
    update(args: unknown): Promise<{ id: string }>
  }
  chatMessage: {
    create(args: unknown): Promise<{ id: string }>
    findMany(args: unknown): Promise<ChatMessageRow[]>
  }
}

/// 新建会话(「新对话」):新会话 updatedAt 最新,自动成为默认会话
export function createSession(
  projectId: string,
  createdById: string,
  db: ChatStoreDatabase,
): Promise<ChatSessionSummary> {
  return db.chatSession.create({
    data: { projectId, createdById },
    select: { id: true, title: true },
  })
}

/// 取项目的默认会话(最新一个);没有则创建
export async function getOrCreateDefaultSession(
  projectId: string,
  createdById: string,
  db: ChatStoreDatabase,
): Promise<ChatSessionSummary> {
  const existing = await db.chatSession.findFirst({
    where: { projectId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true },
  })
  if (existing) return existing
  return db.chatSession.create({
    data: { projectId, createdById },
    select: { id: true, title: true },
  })
}

/// 追加一条消息,并把会话 updatedAt 顶到最新(会话列表按活跃排序)
export async function appendMessage(
  input: { sessionId: string; role: "user" | "assistant"; content: string; parts?: unknown },
  db: ChatStoreDatabase,
): Promise<{ id: string }> {
  const created = await db.chatMessage.create({
    data: {
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      ...(input.parts !== undefined ? { parts: input.parts } : {}),
    },
    select: { id: true },
  })
  await db.chatSession.update({ where: { id: input.sessionId }, data: { updatedAt: new Date() } })
  return created
}

/// 按时间正序取会话历史(回放用)
export function listMessages(
  sessionId: string,
  db: ChatStoreDatabase,
): Promise<ChatMessageRow[]> {
  return db.chatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true, content: true, parts: true, createdAt: true },
  })
}
