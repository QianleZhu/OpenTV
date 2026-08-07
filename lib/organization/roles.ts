// 组织角色与操作规则(纯函数,不碰数据库,便于单测)。
//
// 第一版是**全有全无**:进了组织就能访问该组织的全部项目与技巧库
// (访问控制在 lib/projects/access.ts,判的是「是不是这个组织的成员」)。
// 所以角色目前只约束「对组织本身的管理动作」,不约束「能看哪些项目」。
// 精细到项目级的授权以后再说(ProjectMember 表已预留,尚未启用)。
//
// 但有几条**完整性规则**现在就必须守,否则会把组织弄成没人能管的死状态:
//   · 组织永远至少有一个 owner —— 最后一个 owner 不能被移除,也不能被降级;
//   · 只有 owner 能任免 owner;
//   · 邀请链接不能授予 owner —— 一条链接外流就多一个能解散组织的人,代价太大。

export const ORG_ROLES = ["owner", "admin", "member"] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value)
}

/// 角色的展示信息(UI 的角色标就用它,别在组件里各写一份)
export const ROLE_META: Record<OrgRole, { label: string; hint: string }> = {
  owner: { label: "拥有者", hint: "可管理成员与角色,不可被移除" },
  admin: { label: "管理员", hint: "可邀请与移除成员" },
  member: { label: "成员", hint: "可使用工作区内的全部项目与技巧" },
}

/// 权力大小,数字越大越高。用来判断「能不能动比自己高的人」
const RANK: Record<OrgRole, number> = { owner: 3, admin: 2, member: 1 }

/// 能否邀请他人(建/撤链接)
export function canManageInvites(role: OrgRole): boolean {
  return role === "owner" || role === "admin"
}

export type MemberLike = { userId: string; role: OrgRole }

/// 邀请链接允许授予的角色:不含 owner。
/// 一条链接可能被转发到任何地方,不该有「多一个能解散组织的人」这种后果。
export function assignableByLink(): OrgRole[] {
  return ORG_ROLES.filter((r) => r !== "owner")
}

export type RuleResult = { ok: true } | { ok: false; reason: string }

const OK: RuleResult = { ok: true }
const no = (reason: string): RuleResult => ({ ok: false, reason })

/// 能否把 target 从组织里移除(actor 是操作者)
export function canRemoveMember(
  actor: MemberLike,
  target: MemberLike,
  members: MemberLike[],
): RuleResult {
  if (actor.userId === target.userId) {
    // 自己退出是另一个动作(leaveOrganization),不走「移除成员」这条路,
    // 免得管理员误点把自己踢了还要别人捞回来
    return no("不能移除自己,请使用「退出工作区」")
  }
  if (!canManageInvites(actor.role)) return no("只有拥有者或管理员可以移除成员")
  if (target.role === "owner" && actor.role !== "owner") return no("只有拥有者能移除拥有者")
  if (RANK[target.role] > RANK[actor.role]) return no("不能移除权限比自己高的成员")
  if (target.role === "owner" && countOwners(members) <= 1) {
    return no("这是最后一位拥有者,移除后无人可管理工作区")
  }
  return OK
}

/// 能否把 target 的角色改成 next
export function canChangeRole(
  actor: MemberLike,
  target: MemberLike,
  next: OrgRole,
  members: MemberLike[],
): RuleResult {
  if (!canManageInvites(actor.role)) return no("只有拥有者或管理员可以调整角色")
  if (target.role === next) return no("角色没有变化")
  // 任免 owner 是「交出/给出最高权限」,只有 owner 自己能做
  if (actor.role !== "owner" && (next === "owner" || target.role === "owner")) {
    return no("只有拥有者能任免拥有者")
  }
  if (RANK[target.role] > RANK[actor.role]) return no("不能调整权限比自己高的成员")
  if (target.role === "owner" && next !== "owner" && countOwners(members) <= 1) {
    return no("这是最后一位拥有者,降级后无人可管理工作区")
  }
  return OK
}

/// 能否主动退出组织
export function canLeave(actor: MemberLike, members: MemberLike[]): RuleResult {
  if (actor.role === "owner" && countOwners(members) <= 1) {
    return no("你是最后一位拥有者,请先指定另一位拥有者再退出")
  }
  return OK
}

function countOwners(members: MemberLike[]): number {
  return members.filter((m) => m.role === "owner").length
}
