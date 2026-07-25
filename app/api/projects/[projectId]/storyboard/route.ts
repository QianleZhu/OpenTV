// 脚本节点阶段1 的分镜生成(持久化任务,按 项目+节点)。
//   POST   {nodeId, script, instruction?, model?}  → 写 running 并分离执行生成,立即返回记录
//   GET    ?nodeId=                                 → 读当前记录(running/done/error)或 null
//   PATCH  {nodeId, stage}                          → 更新三段式进度
// 生成在服务端跑并写库,客户端离开也不丢;节点进来读记录、running 时轮询。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { addAsset, deleteAsset, getStoryboard, patchAsset, patchStoryboard, startStoryboard } from "@/lib/script/store"
import type { ScriptAsset, Shot } from "@/lib/script/types"

export const maxDuration = 300

async function guard(request: NextRequest, projectId: string) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return { error: NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 }) }
  return { ok: true as const }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error
  const nodeId = request.nextUrl.searchParams.get("nodeId")
  if (!nodeId) return NextResponse.json({ error: "缺少 nodeId" }, { status: 400 })
  const record = await getStoryboard(projectId, nodeId)
  return NextResponse.json(record, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as
    | { nodeId?: string; script?: string; instruction?: string; model?: string; style?: string }
    | null
  const nodeId = body?.nodeId?.trim()
  const script = body?.script?.trim()
  if (!nodeId) return NextResponse.json({ error: "缺少 nodeId" }, { status: 400 })
  if (!script) return NextResponse.json({ error: "剧本不能为空" }, { status: 400 })

  const record = await startStoryboard(projectId, nodeId, {
    script,
    instruction: body?.instruction,
    model: body?.model,
    style: body?.style,
  })
  return NextResponse.json(record, { headers: { "Cache-Control": "no-store" } })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as
    | {
        nodeId?: string
        stage?: number
        shots?: Shot[]
        assets?: ScriptAsset[]
        assetId?: string
        asset?: Partial<ScriptAsset>
        addAsset?: ScriptAsset
        removeAssetId?: string
      }
    | null
  const nodeId = body?.nodeId?.trim()
  if (!nodeId) return NextResponse.json({ error: "缺少 nodeId" }, { status: 400 })
  // 新增资产
  if (body?.addAsset) {
    await addAsset(projectId, nodeId, body.addAsset)
    return NextResponse.json({ ok: true })
  }
  // 删除资产
  if (body?.removeAssetId) {
    await deleteAsset(projectId, nodeId, body.removeAssetId)
    return NextResponse.json({ ok: true })
  }
  // 单个资产精准更新(改名 / 改生图提示词 / 上传图)走 patchAsset,避免与整块写抢覆盖
  if (body?.assetId && body.asset) {
    await patchAsset(projectId, nodeId, body.assetId, body.asset)
    return NextResponse.json({ ok: true })
  }
  await patchStoryboard(projectId, nodeId, {
    stage: typeof body?.stage === "number" ? body.stage : undefined,
    shots: Array.isArray(body?.shots) ? body.shots : undefined,
    assets: Array.isArray(body?.assets) ? body.assets : undefined,
  })
  return NextResponse.json({ ok: true })
}
