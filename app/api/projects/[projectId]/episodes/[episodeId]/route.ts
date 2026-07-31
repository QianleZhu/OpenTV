// 单集:读文档 / 存文档(乐观锁)/ 改名 / 删除。
//
// 文档挂在**集**上而不是运行上 —— 这是对 spec §8 的修正:挂在运行上的话,
// 重跑一次 = 新运行 = 新文档,人的手改全丢。挂在集上,重跑/只重配音改的都是同一份。
import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { deleteEpisode, getEpisode, renameEpisode, saveEpisodeDoc } from "@/lib/workflow/store"
import { parseVideoDoc } from "@/lib/video-dsl/schema"

type Ctx = { params: Promise<{ projectId: string; episodeId: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const episode = await getEpisode(projectId, episodeId)
  if (!episode) return NextResponse.json({ error: "集不存在" }, { status: 404 })
  return NextResponse.json({ episode })
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { doc?: unknown; baseVersion?: string | null }
    | null

  // 走 parseVideoDoc 而不是 schema.safeParse:后者每个字段都有默认值,任意对象都能被
  // 填成一份空文档而「解析成功」——那样一个格式错误的请求会把这一集洗空。
  const doc = parseVideoDoc(body?.doc)
  if (!doc) {
    return NextResponse.json({ error: "视频文档不合法(缺少 scenes 或版本号对不上)" }, { status: 400 })
  }

  const result = await saveEpisodeDoc(projectId, episodeId, doc, body?.baseVersion).catch(
    () => null,
  )
  if (!result) return NextResponse.json({ error: "集不存在" }, { status: 404 })

  if (!result.ok) {
    return NextResponse.json(
      { error: "这一集已在其它地方被修改", version: result.version },
      { status: 409 },
    )
  }
  return NextResponse.json({ ok: true, version: result.version })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as { title?: string } | null
  const title = body?.title?.trim()
  if (!title) return NextResponse.json({ error: "标题不能为空" }, { status: 400 })

  await renameEpisode(projectId, episodeId, title.slice(0, 80))
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  await deleteEpisode(projectId, episodeId)
  return NextResponse.json({ ok: true })
}
