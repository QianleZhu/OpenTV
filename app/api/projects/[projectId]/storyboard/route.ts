import { EditConflict } from "@/lib/canvas/merge-fields"
// 脚本节点阶段1 的分镜生成(持久化任务,按 项目+节点)。
//   POST   {nodeId, script, instruction?, model?}  → 写 running 并分离执行生成,立即返回记录
//   GET    ?nodeId=                                 → 读当前记录(running/done/error)或 null
//   PATCH  {nodeId, stage}                          → 更新三段式进度
// 生成在服务端跑并写库,客户端离开也不丢;节点进来读记录、running 时轮询。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { withProjectAi } from "@/lib/credentials/route"
import { resolveActiveOrganization } from "@/lib/active-org"
import { getPromptSkill } from "@/lib/skills/store"
import { ensureOrgPresets, getDefaultStyleSkillIds } from "@/lib/script/styles/store"
import { addAsset, deleteAsset, getStoryboard, patchAsset, patchShot, patchStoryboard, startStoryboard } from "@/lib/script/store"
import type { ScriptAsset, Shot, StepSkills } from "@/lib/script/types"

export const maxDuration = 300

/// 读记录/更新进度只要项目权限(POST 走 withProjectAi:另外还要该组织的 AI 密钥)
async function guard(request: NextRequest, projectId: string) {
  const gate = await requireProjectAccess(request, projectId)
  return gate.ok ? { ok: true as const } : { error: gate.response }
}

/// 每步技巧 id → 技巧正文;节点没选技巧则回落到工作区「默认风格(预置优先)」的技巧。
async function resolveSkillBodies(request: NextRequest, ids?: StepSkills): Promise<StepSkills | undefined> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return undefined
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return undefined
  await ensureOrgPresets(organizationId, session.user.id) // 保证有预置风格

  const empty = !ids || (!ids.script?.length && !ids.shots?.length && !ids.image?.length && !ids.compose?.length)
  const effective = empty ? ((await getDefaultStyleSkillIds(organizationId)) ?? undefined) : ids
  if (!effective) return undefined

  const toBodies = async (list?: string[]) => {
    if (!list?.length) return undefined
    const rows = await Promise.all(list.map((id) => getPromptSkill(organizationId, id, prisma)))
    const bodies = rows.map((r) => r?.body).filter((b): b is string => !!b && b.trim().length > 0)
    return bodies.length ? bodies : undefined
  }
  return {
    script: await toBodies(effective.script),
    shots: await toBodies(effective.shots),
    image: await toBodies(effective.image),
  }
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

// 这里真跑 LangGraph 生成 → 要该组织的 AI 密钥;分离执行的后台任务也在同一个凭证上下文里
export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { nodeId?: string; script?: string; instruction?: string; model?: string; style?: string; skills?: StepSkills }
    | null
  const nodeId = body?.nodeId?.trim()
  const script = body?.script?.trim()
  if (!nodeId) return NextResponse.json({ error: "缺少 nodeId" }, { status: 400 })
  if (!script) return NextResponse.json({ error: "剧本不能为空" }, { status: 400 })

  // 每步选中的技巧:id → body(组织级技巧库)。失败/不存在的忽略。
  const skills = await resolveSkillBodies(request, body?.skills)

  const record = await startStoryboard(projectId, nodeId, {
    script,
    instruction: body?.instruction,
    model: body?.model,
    skills,
  })
  return NextResponse.json(record, { headers: { "Cache-Control": "no-store" } })
})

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
        shotId?: string
        shot?: Partial<Shot>
        baseVersion?: string
      }
    | null
  const nodeId = body?.nodeId?.trim()
  if (!nodeId) return NextResponse.json({ error: "缺少 nodeId" }, { status: 400 })
  try {
    // 单个分镜精准更新(组节点里改提示词等),避免与整块 shots 写抢覆盖
    if (body?.shotId && body.shot) {
      await patchShot(projectId, nodeId, body.shotId, body.shot)
      return NextResponse.json({ ok: true })
    }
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
      baseVersion: typeof body?.baseVersion === "string" ? body.baseVersion : undefined,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    // 让工作台能保留本地输入并展示服务端的新内容。
    if (!(error instanceof EditConflict)) throw error
    return NextResponse.json({
      error: error.message, id: error.id, field: error.field, latest: error.latest,
    }, { status: 409 })
  }
}
