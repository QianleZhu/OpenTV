// POST = 脚本节点阶段1:剧本 → LangGraph 多步生成(提炼资产→分镜→校对→修订)。
// 以 NDJSON 流式返回:每步一行 {type:"step",label},最后一行 {type:"result",assets,shots};
// 出错则 {type:"error",error}。生成较慢(串多次模型调用),放长超时上限。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { streamStoryboard } from "@/lib/script/storyboard"

export const maxDuration = 300

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as
    | { script?: string; instruction?: string; model?: string }
    | null
  const script = body?.script?.trim()
  if (!script) return NextResponse.json({ error: "剧本不能为空" }, { status: 400 })

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"))
      try {
        let hasShots = false
        for await (const ev of streamStoryboard({ script, instruction: body?.instruction, model: body?.model })) {
          if (ev.type === "result") hasShots = ev.shots.length > 0
          send(ev)
        }
        if (!hasShots) send({ type: "error", error: "未能从剧本生成分镜,请补充更多剧情细节" })
      } catch (e) {
        console.error("[storyboard] 生成失败", e)
        send({ type: "error", error: e instanceof Error ? e.message : "生成失败,请重试" })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  })
}
