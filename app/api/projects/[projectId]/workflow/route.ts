// 工作流视频文档的持久化端点(项目 1:1),与 canvas 那条对称。
// 读取走 server page(app/workflow/[projectId])直接查库,所以这里只需要 PUT。
//
// 存进去的是 **Video DSL 的语义层文档**,不是渲染器入参 —— 落库前用 zod 校验一遍,
// 这样库里永远是合法文档,渲染/编译端不用到处做防御性判空。

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { parseVideoDoc } from "@/lib/video-dsl/schema"

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { doc?: unknown; baseVersion?: string | null }
    | null

  // 走 parseVideoDoc 而不是 schema.safeParse:后者每个字段都有默认值,任意对象都能
  // 被填成一份空文档而「解析成功」—— 那样一个格式错误的请求会把用户的视频洗成空的。
  // parseVideoDoc 会先确认它长得像文档,顺带把 v1 老文档升级上来。
  const doc = parseVideoDoc(body?.doc)
  if (!doc) {
    return NextResponse.json(
      { error: "视频文档不合法(缺少 scenes 或版本号对不上)" },
      { status: 400 },
    )
  }

  // 乐观锁:与 canvas 同一套语义 —— 客户端带上它加载时的 updatedAt,
  // 库里已被别处改过就 409,避免旧页签整份盖掉。不带 baseVersion 时放行(首存/兼容)。
  const existing = await prisma.workflow.findUnique({
    where: { projectId },
    select: { updatedAt: true },
  })
  if (existing && body?.baseVersion != null && existing.updatedAt.toISOString() !== body.baseVersion) {
    return NextResponse.json(
      { error: "该工作流已在其它地方被修改", version: existing.updatedAt.toISOString() },
      { status: 409 },
    )
  }

  const saved = await prisma.workflow.upsert({
    where: { projectId },
    update: { doc, docVersion: doc.version },
    create: { projectId, doc, docVersion: doc.version },
  })

  return NextResponse.json({ ok: true, version: saved.updatedAt.toISOString() })
}
