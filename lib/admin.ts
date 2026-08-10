// 平台管理员判定 —— 管两件事:谁能进 /prompts 改系统提示词,谁能进 /pricing 改积分定价。
//
// 这两样都是**平台级**的(不像技巧库按工作区分),改一处影响所有用户,所以不能用
// 「登录即可」当门槛(注册是邀请制,会有朋友进来)。改价尤其如此:改错一位小数就是
// 全站白送或全站宰客。
//
// 规则与邀请码同一哲学:
//   · ADMIN_EMAILS(逗号分隔)配了 → 只有名单内的邮箱是管理员
//   · 生产环境没配 → **没有管理员**(fail closed,别因为忘了配就把平台提示词敞开)
//   · 开发环境没配 → 放开,方便本地调试
export function isPlatformAdmin(
  email: string | null | undefined,
  environment: { ADMIN_EMAILS?: string; NODE_ENV?: string } = process.env,
): boolean {
  const configured = (environment.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

  if (configured.length > 0) {
    return !!email && configured.includes(email.trim().toLowerCase())
  }
  return environment.NODE_ENV !== "production"
}
