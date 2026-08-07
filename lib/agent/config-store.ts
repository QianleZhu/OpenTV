// 规划 Agent 配置的服务端读写(prisma)。每人每项目一份。纯数据/校验在 config.ts。

import { prisma } from "@/lib/db"
import { DEFAULT_AGENT_CONFIG, normalizeAgentConfig, type AgentConfigData } from "./config"

/// 取某用户在某项目的 Agent 配置;无记录返回默认(不建行,首次保存时才落库)
export async function getAgentConfig(projectId: string, userId: string): Promise<AgentConfigData> {
  const row = await prisma.agentConfig.findUnique({
    where: { projectId_userId: { projectId, userId } },
  })
  return row ? normalizeAgentConfig(row as Partial<AgentConfigData>) : { ...DEFAULT_AGENT_CONFIG }
}

/// 合并补丁并 upsert(按 项目+用户);返回规整后的完整配置
export async function upsertAgentConfig(
  projectId: string,
  userId: string,
  patch: Partial<AgentConfigData>,
): Promise<AgentConfigData> {
  const current = await getAgentConfig(projectId, userId)
  // 只合并「显式提供」的键(去掉 undefined),避免部分更新把其它字段重置成默认
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  const next = normalizeAgentConfig({ ...current, ...clean })
  const row = {
    model: next.model,
    thinking: next.thinking,
    temperature: next.temperature,
    maxTurns: next.maxTurns,
    instructions: next.instructions,
    tools: next.tools, // Json 存字符串数组
    // 记下「这次保存时目录里有哪些」,以后加新工具才分得清「主动关掉」和「还没见过」
    toolsSeen: next.toolsSeen,
  }
  await prisma.agentConfig.upsert({
    where: { projectId_userId: { projectId, userId } },
    create: { projectId, userId, ...row },
    update: row,
  })
  return next
}
