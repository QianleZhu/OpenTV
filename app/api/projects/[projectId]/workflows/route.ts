import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { createWorkflow, listWorkflows } from "@/lib/workflow/project-workflows"
import { getPreset } from "@/lib/agent/skills"
import { getContentObject } from "@/lib/content/store"
import { validateGraph, type WorkflowGraph } from "@/lib/workflow/graph"

/// 列出项目的所有工作流(供画布右上角切换器)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const workflows = await listWorkflows(projectId, prisma)
  return NextResponse.json(
    { workflows },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  // 可选:从蓝图预设实例化。绑内容 → 参数从内容自动推导、可直接跑;
  // 不绑内容(contentId 缺省)→ 用预设默认参数建「骨架」,content_input 未绑定,稍后在画布绑定再跑。
  preset: z.object({ presetId: z.string().min(1), contentId: z.string().min(1).optional() }).optional(),
})

/// 从蓝图预设实例化出图;任一步不过返回错误响应
async function graphFromPreset(
  projectId: string,
  preset: { presetId: string; contentId?: string },
): Promise<{ ok: true; graph: WorkflowGraph } | { ok: false; status: number; error: string; details?: unknown }> {
  const found = getPreset(preset.presetId)
  if (!found) return { ok: false, status: 400, error: "蓝图不存在" }

  // 绑内容 → deriveParams 从内容推参;不绑 → 空参走 schema 默认(骨架)
  let rawParams: unknown = {}
  let boundContentId = ""
  if (preset.contentId) {
    const content = await getContentObject(projectId, preset.contentId, prisma)
    if (!content) return { ok: false, status: 404, error: "内容对象不存在或不属于本项目" }
    rawParams = found.preset.deriveParams?.(content.data) ?? {}
    boundContentId = preset.contentId
  }
  const params = found.preset.paramsSchema.safeParse(rawParams)
  if (!params.success) {
    return { ok: false, status: 400, error: "蓝图参数不合法", details: params.error.issues.slice(0, 3) }
  }
  // boundContentId 为空 → content_input.contentObjectId="",画布上显示未绑定,用户再绑
  const graph = found.preset.build(boundContentId, params.data)
  const validation = validateGraph(graph)
  if (!validation.ok) {
    return { ok: false, status: 422, error: "蓝图图校验未通过", details: validation.errors }
  }
  return { ok: true, graph }
}

/// 新建一个工作流(种子图打底);返回新建的 { id, name }
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "工作流名称不合法(1–40 字)" }, { status: 400 })
  }

  // 从蓝图建则先实例化出图;否则空白种子图
  let graph: WorkflowGraph | undefined
  if (parsed.data.preset) {
    const result = await graphFromPreset(projectId, parsed.data.preset)
    if (!result.ok) {
      return NextResponse.json({ error: result.error, details: result.details }, { status: result.status })
    }
    graph = result.graph
  }

  const workflow = await createWorkflow(
    { projectId, createdById: session.user.id, name: parsed.data.name, graph },
    prisma,
  )
  return NextResponse.json({ workflow }, { status: 201 })
}
