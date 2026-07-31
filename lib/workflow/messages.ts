// 某一集的 Agent 对话消息。
//
// 「切换会话 = 切换集数」—— 所以没有 session 这层实体,消息直接挂在集上。
// 画布侧的 ChatSession/ChatMessage 是另一形态的,不复用(CLAUDE.md:两形态不为复用而耦合)。
import "server-only"

import type { UIMessage } from "ai"
import { prisma } from "@/lib/db"

/// UIMessage 的纯文本投影(落库的 content,展示/检索用)
export function textOf(message: UIMessage): string {
  return message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n")
}

/// 读某一集的历史消息(UIMessage 形状,前端 useChat 可直接喂)。
export async function listEpisodeMessages(episodeId: string): Promise<UIMessage[]> {
  const rows = await prisma.episodeMessage.findMany({
    where: { episodeId },
    orderBy: { createdAt: "asc" },
  })
  return rows.map((row) => ({
    id: row.id,
    role: row.role as UIMessage["role"],
    // parts 里存的是完整轨迹(含工具调用);缺失时退回纯文本,老数据也能显示
    parts: (row.parts as UIMessage["parts"] | null) ?? [{ type: "text", text: row.content }],
  }))
}

export async function appendEpisodeMessage(input: {
  episodeId: string
  role: "user" | "assistant"
  content: string
  parts?: unknown
}): Promise<void> {
  await prisma.episodeMessage.create({
    data: {
      episodeId: input.episodeId,
      role: input.role,
      content: input.content,
      parts: (input.parts as never) ?? undefined,
    },
  })
}

/// 清空某一集的对话(用户主动「重新开始」时用)。
export async function clearEpisodeMessages(episodeId: string): Promise<void> {
  await prisma.episodeMessage.deleteMany({ where: { episodeId } })
}
