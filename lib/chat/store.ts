// 聊天数据访问:规划 Agent 的会话与消息。
// v1 每项目一个默认会话(取最新,没有则建)。生产传 prisma,测试注入假库。

export type ChatSessionSummary = { id: string; title: string; skillId: string | null }
export type ChatSessionListItem = { id: string; title: string; updatedAt: Date }

/// 会话默认标题(与 schema default 一致);首条用户消息到达时据此自动命名
export const DEFAULT_SESSION_TITLE = "默认会话"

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
    findMany(args: unknown): Promise<ChatSessionListItem[]>
    create(args: unknown): Promise<ChatSessionSummary>
    update(args: unknown): Promise<{ id: string }>
    delete(args: unknown): Promise<{ id: string }>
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
    select: { id: true, title: true, skillId: true },
  })
}

/// 项目下的会话列表(按最近活跃排序,供切换)
export function listSessions(
  projectId: string,
  db: ChatStoreDatabase,
): Promise<ChatSessionListItem[]> {
  return db.chatSession.findMany({
    where: { projectId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, updatedAt: true },
  })
}

/// 取指定会话(校验属于该项目);不存在返回 null
export function findSession(
  sessionId: string,
  projectId: string,
  db: ChatStoreDatabase,
): Promise<ChatSessionSummary | null> {
  return db.chatSession.findFirst({
    where: { id: sessionId, projectId },
    select: { id: true, title: true, skillId: true },
  })
}

/// 锁定本会话的领域技能包(首轮意图识别后写入);整段对话复用,后续不再重判
export async function setSessionSkill(
  sessionId: string,
  skillId: string,
  db: ChatStoreDatabase,
): Promise<void> {
  await db.chatSession.update({ where: { id: sessionId }, data: { skillId } })
}

/// 首条用户消息后自动命名会话:标题仍为默认时,用消息首行(截断)命名,便于会话列表辨识
export async function autoTitleSession(
  sessionId: string,
  currentTitle: string,
  firstUserText: string,
  db: ChatStoreDatabase,
): Promise<void> {
  if (currentTitle !== DEFAULT_SESSION_TITLE) return
  const title = firstUserText.replace(/\s+/g, " ").trim().slice(0, 24)
  if (!title) return
  await db.chatSession.update({ where: { id: sessionId }, data: { title } })
}

/// 删除会话(校验归属;硬删——消息随外键级联删除)。不属于该项目返回 null。
export async function deleteSession(
  sessionId: string,
  projectId: string,
  db: ChatStoreDatabase,
): Promise<{ id: string } | null> {
  const found = await db.chatSession.findFirst({
    where: { id: sessionId, projectId },
    select: { id: true, title: true, skillId: true },
  })
  if (!found) return null
  return db.chatSession.delete({ where: { id: sessionId }, select: { id: true } })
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
    select: { id: true, title: true, skillId: true },
  })
  if (existing) return existing
  return db.chatSession.create({
    data: { projectId, createdById },
    select: { id: true, title: true, skillId: true },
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
