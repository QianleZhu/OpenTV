// 节点执行模板(生产路径的唯一咽喉):
//   1. 查注册表拿到节点定义(声明+执行一体,见 node-spec.ts 规范)
//   2. 注入能力:ai = 配置了供应商 ? 网关 : null(节点自行决定真跑还是演示降级)
//   3. node.execute(ctx)
//   4. 产物转存:输出里的临时 URL 统一下载 → 传 OSS → 换成自家地址
// 引擎、节点、供应商三层互不认识:引擎只认注册表,节点只认 ctx.ai 接口。

import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import type { AiGateway } from "@/lib/ai/gateway"
import { resolvePortType, type ExecutionContext, type NodeActivity } from "../node-spec"
import { emitRunEvent } from "./events"
import { getWorkflowNode } from "../nodes/registry"
import {
  persistOutputArtifacts,
  type ArtifactDeps,
  type ArtifactMeta,
} from "./persist-artifacts"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/// 需要把临时 URL 转存到 OSS 的端口类型(供应商返回的都是临时地址)
const MEDIA_PORT_TYPES = new Set(["image", "video", "audio"])

function resolveAi(): AiGateway | null {
  // 当前供应商(经注册表选出)已配置则真跑,否则返回 null → 节点降级到演示桩
  return getConfiguredProvider()?.gateway() ?? null
}

function isOssConfigured(): boolean {
  return Boolean(process.env.OSS_BUCKET && process.env.OSS_ACCESS_KEY_ID)
}

const artifactDeps: ArtifactDeps = {
  fetchImpl: fetch,
  // 生成产物公开可读(供画布/历史直接展示);知识库等敏感文件另走私有+签名 URL。
  // 动态导入:storage 客户端在模块加载时读 OSS 环境变量,未配置的环境不能被拖着一起炸
  upload: async ({ key, body, contentType }) => {
    const { uploadBuffer } = await import("@/lib/storage/upload")
    return uploadBuffer(key, body, { contentType, acl: "public-read" })
  },
}

export async function executeNode(
  nodeType: string,
  context: ExecutionContext,
  meta?: ArtifactMeta,
): Promise<Record<string, unknown>> {
  const node = getWorkflowNode(nodeType)
  if (!node) throw new Error(`未知节点类型 "${nodeType}",无法执行`)

  const ai = resolveAi()
  // 演示模式(无供应商)加一点模拟耗时,画布上能看到推进节奏;真调用自带耗时
  if (!ai) await sleep(800 + Math.random() * 1400)

  // Agent 节点的语言模型工厂(与 ai 同一个配置开关);惰性导入避免未配置环境的模块加载副作用
  const agentModel = ai
    ? (await import("@/lib/ai/agent-model")).getAgentModel
    : null

  // 内部活动上报:绑定当前 (runId, nodeId),转成 activity 事件推到 SSE。
  // 无 meta(测试注入的执行器不走这里)则不上报。
  const emitActivity = meta
    ? (activity: NodeActivity) =>
        emitRunEvent(meta.runId, { type: "activity", nodeId: meta.nodeId, activity })
    : undefined

  // 视频合成渲染能力(compose 节点用);惰性导入,只有真调用时才加载渲染实现
  // (含 node 内置/子进程 Remotion),从而不进节点声明/客户端图。
  const renderVideo = async (opts: {
    projectId: string
    input: unknown
    codec?: "h264" | "h265"
  }) => {
    const { renderPromoVideo } = await import("@/lib/video/render")
    return renderPromoVideo(opts)
  }

  let outputs = await node.execute({
    ...context,
    ai,
    agentModel,
    emitActivity,
    nodeId: meta?.nodeId,
    projectId: meta?.projectId,
    runId: meta?.runId,
    renderVideo,
  })

  if (meta && isOssConfigured()) {
    // 只对媒体端口做转存;结构化/文本端口(可能含普通 url 字段)不碰
    const mediaPorts = new Set(
      node.outputs
        .filter((port) => MEDIA_PORT_TYPES.has(resolvePortType(port, context.config)))
        .map((port) => port.name),
    )
    if (mediaPorts.size > 0) {
      outputs = await persistOutputArtifacts(outputs, meta, artifactDeps, mediaPorts)
    }
  }
  return outputs
}
