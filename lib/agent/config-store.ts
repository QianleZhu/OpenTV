// 规划 Agent 配置的服务端读写(prisma)。纯数据/校验在 config.ts。

import { prisma } from "@/lib/db"
import { DEFAULT_AGENT_CONFIG, normalizeAgentConfig, type AgentConfigData } from "./config"

/// 取项目的 Agent 配置;无记录返回默认(不建行,首次保存时才落库)
export async function getAgentConfig(projectId: string): Promise<AgentConfigData> {
  const row = await prisma.agentConfig.findUnique({ where: { projectId } })
  return row ? normalizeAgentConfig(row as Partial<AgentConfigData>) : { ...DEFAULT_AGENT_CONFIG }
}

/// 合并补丁并 upsert;返回规整后的完整配置
export async function upsertAgentConfig(
  projectId: string,
  patch: Partial<AgentConfigData>,
): Promise<AgentConfigData> {
  const current = await getAgentConfig(projectId)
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
  }
  await prisma.agentConfig.upsert({
    where: { projectId },
    create: { projectId, ...row },
    update: row,
  })
  return next
}
