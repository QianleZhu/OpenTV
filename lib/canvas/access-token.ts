import { prisma } from "@/lib/db"
import { decryptSecret } from "@/lib/crypto/secret"
import { findAccessibleProject } from "@/lib/projects/access"

export type AccessTokenContext = {
  tokenId: string
  userId: string
  scopes: string[]
  /// 可选的默认项目 ID（例如从请求头 X-Project-Id 传入）。
  defaultProjectId: string | null
}

export type CanvasTokenContext = {
  tokenId: string
  projectId: string
  organizationId: string
  userId: string
  scopes: string[]
}

export type AccessTokenResult =
  | { ok: true; ctx: AccessTokenContext }
  | { ok: false; response: Response }

export type CanvasTokenResult =
  | { ok: true; ctx: CanvasTokenContext }
  | { ok: false; response: Response }

// 解密 Bearer 用户令牌并实时核对数据库记录，撤销后立刻失效。
export async function verifyAccessToken(request: Request): Promise<AccessTokenResult> {
  let tokenId: string
  try {
    const raw = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? ""
    const value = decryptSecret(raw)
    if (!value.startsWith("canvas:")) throw new Error("前缀不匹配")
    tokenId = value.slice(7)
  } catch {
    return { ok: false, response: Response.json({ error: "访问令牌无效" }, { status: 401 }) }
  }
  const token = await prisma.canvasAccessToken.findUnique({ where: { id: tokenId } })
  if (!token || !token.scopes.includes("read")) {
    return { ok: false, response: Response.json({ error: "访问令牌已失效或缺少读取权限" }, { status: 403 }) }
  }
  const headerProject = request.headers.get("x-project-id")?.trim() || null
  return {
    ok: true,
    ctx: {
      tokenId,
      userId: token.userId,
      scopes: token.scopes,
      defaultProjectId: headerProject,
    },
  }
}

// 校验指定画布项目对当前用户令牌是否可访问（每次实时核对组织成员身份）。
export async function resolveCanvasProject(
  auth: AccessTokenContext,
  requestedProjectId?: string | null,
): Promise<CanvasTokenResult> {
  const projectId = requestedProjectId?.trim() || auth.defaultProjectId
  if (!projectId) {
    return { ok: false, response: Response.json({ error: "请指定 projectId（可先调用 project_list 查看可用项目）" }, { status: 400 }) }
  }
  const project = await findAccessibleProject(projectId, auth.userId)
  if (!project || project.kind !== "canvas") {
    return { ok: false, response: Response.json({ error: "项目不存在或无权访问" }, { status: 403 }) }
  }
  return {
    ok: true,
    ctx: {
      tokenId: auth.tokenId,
      projectId: project.id,
      organizationId: project.organizationId,
      userId: auth.userId,
      scopes: auth.scopes,
    },
  }
}

// 画布路由的统一入口：校验用户令牌 + 校验目标项目归属与成员身份。
export async function verifyCanvasToken(
  request: Request,
  expectedProjectId?: string,
): Promise<CanvasTokenResult> {
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth
  return resolveCanvasProject(auth.ctx, expectedProjectId)
}
