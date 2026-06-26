-- 为所有表和关键字段添加 PostgreSQL 级别的注释，方便 DBA 工具（pgAdmin、TablePlus 等）直接查阅。
-- 注释内容与 schema.prisma 中的 /// 文档注释保持一致。

-- ─────────────── user ───────────────
COMMENT ON TABLE "user" IS '平台用户账号。每个注册用户一行，是整个系统的权限主体。同一邮箱通过不同登录方式绑定后仍指向同一 User。';
COMMENT ON COLUMN "user"."id"            IS 'CUID 主键';
COMMENT ON COLUMN "user"."name"          IS '显示名称（注册时填写，可后续修改）';
COMMENT ON COLUMN "user"."email"         IS '登录邮箱，全局唯一。也是 OTP 验证码的发送目标';
COMMENT ON COLUMN "user"."emailVerified" IS '邮箱是否已通过 OTP 验证。false 时无法登录';
COMMENT ON COLUMN "user"."image"         IS '头像 URL（来自社交登录或用户自行上传）';
COMMENT ON COLUMN "user"."handle"        IS '用户唯一短标识（@handle），用于 @ 提及和公开个人页，可选';
COMMENT ON COLUMN "user"."createdAt"     IS '账号创建时间';
COMMENT ON COLUMN "user"."updatedAt"     IS '账号信息最后更新时间';

-- ─────────────── session ───────────────
COMMENT ON TABLE "session" IS '登录会话。每次成功登录生成一行，token 写入客户端 Cookie。用户登出或 token 过期后失效。';
COMMENT ON COLUMN "session"."id"                   IS 'CUID 主键';
COMMENT ON COLUMN "session"."expiresAt"            IS '会话过期时间。过期后需重新登录';
COMMENT ON COLUMN "session"."token"                IS '会话令牌，写入 Cookie，请求时带给服务端验证。全局唯一';
COMMENT ON COLUMN "session"."ipAddress"            IS '登录时的客户端 IP（用于安全审计）';
COMMENT ON COLUMN "session"."userAgent"            IS '登录时的浏览器 User-Agent（用于设备识别和异常检测）';
COMMENT ON COLUMN "session"."activeOrganizationId" IS '当前切换到的组织 ID。用户在多组织间切换工作区时更新';
COMMENT ON COLUMN "session"."userId"               IS '所属用户 ID';
COMMENT ON COLUMN "session"."createdAt"            IS '会话创建时间';
COMMENT ON COLUMN "session"."updatedAt"            IS '会话最后更新时间';

-- ─────────────── account ───────────────
COMMENT ON TABLE "account" IS '登录方式（provider 绑定）。一个 User 可有多行 Account，对应多种登录方式。同一已验证邮箱的不同 provider 自动合并到同一 userId。';
COMMENT ON COLUMN "account"."id"                   IS 'CUID 主键';
COMMENT ON COLUMN "account"."accountId"            IS 'provider 侧的用户 ID（如 Google sub、GitHub id、或本地 email）';
COMMENT ON COLUMN "account"."providerId"           IS '登录方式标识：credential（邮件密码）| google | github | wechat';
COMMENT ON COLUMN "account"."userId"               IS '关联的平台用户 ID';
COMMENT ON COLUMN "account"."accessToken"          IS 'OAuth 访问令牌（用于代表用户调用第三方 API）';
COMMENT ON COLUMN "account"."refreshToken"         IS 'OAuth 刷新令牌（用于无感续签 accessToken）';
COMMENT ON COLUMN "account"."idToken"              IS 'OIDC ID Token（包含用户身份声明）';
COMMENT ON COLUMN "account"."accessTokenExpiresAt" IS 'accessToken 过期时间';
COMMENT ON COLUMN "account"."refreshTokenExpiresAt" IS 'refreshToken 过期时间';
COMMENT ON COLUMN "account"."scope"               IS 'OAuth 授权范围，如 "openid email profile"';
COMMENT ON COLUMN "account"."password"            IS '密码哈希（bcrypt）。仅 credential 登录方式使用，社交登录为 null';
COMMENT ON COLUMN "account"."createdAt"           IS '账号绑定时间';
COMMENT ON COLUMN "account"."updatedAt"           IS '账号信息最后更新时间';

-- ─────────────── verification ───────────────
COMMENT ON TABLE "verification" IS '一次性验证凭证（better-auth 内部使用）。覆盖邮箱 OTP 验证码、邮箱验证链接、密码重置令牌三类场景。';
COMMENT ON COLUMN "verification"."id"         IS 'CUID 主键';
COMMENT ON COLUMN "verification"."identifier" IS '验证目标标识，通常为用户邮箱地址';
COMMENT ON COLUMN "verification"."value"      IS '验证码或令牌值（已哈希存储）';
COMMENT ON COLUMN "verification"."expiresAt"  IS '凭证过期时间（OTP 默认 10 分钟）';
COMMENT ON COLUMN "verification"."createdAt"  IS '凭证创建时间';
COMMENT ON COLUMN "verification"."updatedAt"  IS '凭证最后更新时间';

-- ─────────────── organization ───────────────
COMMENT ON TABLE "organization" IS '组织（工作区）。计费和审计的主体。用户注册时自动创建一个 personal 类型的个人空间。';
COMMENT ON COLUMN "organization"."id"        IS 'CUID 主键';
COMMENT ON COLUMN "organization"."name"      IS '组织显示名称（如"张三的空间"、"Acme 团队"）';
COMMENT ON COLUMN "organization"."slug"      IS 'URL 友好标识，全局唯一（如 zhangsan-abc123）。用于工作区 URL';
COMMENT ON COLUMN "organization"."logo"      IS '组织 Logo 图片 URL';
COMMENT ON COLUMN "organization"."metadata"  IS '扩展元数据（JSON 字符串，存储自定义属性）';
COMMENT ON COLUMN "organization"."type"      IS '组织类型：personal（个人空间，注册自动创建）| team（团队，手动创建）';
COMMENT ON COLUMN "organization"."plan"      IS '订阅套餐：free | pro | team | enterprise';
COMMENT ON COLUMN "organization"."credits"   IS 'AI 消耗积分余额（充值后增加，调用 AI 时扣减）';
COMMENT ON COLUMN "organization"."createdAt" IS '组织创建时间';

-- ─────────────── member ───────────────
COMMENT ON TABLE "member" IS '组织成员关系。记录哪些用户属于某组织及其角色权限。owner 唯一；admin/member 可多个。';
COMMENT ON COLUMN "member"."id"             IS 'CUID 主键';
COMMENT ON COLUMN "member"."organizationId" IS '所属组织 ID';
COMMENT ON COLUMN "member"."userId"         IS '成员用户 ID';
COMMENT ON COLUMN "member"."role"           IS '组织内角色：owner（所有者，唯一）| admin（管理员）| member（普通成员）';
COMMENT ON COLUMN "member"."createdAt"      IS '成员加入时间';

-- ─────────────── invitation ───────────────
COMMENT ON TABLE "invitation" IS '组织邀请记录。向外部邮箱发出邀请时生成，被邀请人接受后成为 Member。不自动删除，保留审计记录。';
COMMENT ON COLUMN "invitation"."id"             IS 'CUID 主键';
COMMENT ON COLUMN "invitation"."organizationId" IS '邀请所属组织 ID';
COMMENT ON COLUMN "invitation"."email"          IS '被邀请人邮箱（可能尚未注册平台）';
COMMENT ON COLUMN "invitation"."role"           IS '接受邀请后的目标角色（默认 member）';
COMMENT ON COLUMN "invitation"."status"         IS '邀请状态：pending（待接受）| accepted（已接受）| expired（已过期）';
COMMENT ON COLUMN "invitation"."expiresAt"      IS '邀请过期时间';
COMMENT ON COLUMN "invitation"."inviterId"      IS '发出邀请的用户 ID';

-- ─────────────── project ───────────────
COMMENT ON TABLE "project" IS '内容项目（一个 topic/series）。chat（规划层）和 workflow（生产层）都挂在 Project 下。一个组织可拥有多个项目。';
COMMENT ON COLUMN "project"."id"             IS 'CUID 主键';
COMMENT ON COLUMN "project"."organizationId" IS '所属组织 ID（计费归属）';
COMMENT ON COLUMN "project"."name"           IS '项目名称（如"科技圈每日快讯"）';
COMMENT ON COLUMN "project"."slug"           IS 'URL 友好标识，同一组织内唯一';
COMMENT ON COLUMN "project"."status"         IS '项目状态：active（运行中）| draft（草稿）| paused（已暂停）';
COMMENT ON COLUMN "project"."styleTags"      IS '内容风格标签数组（如 ["科技","简洁","竖屏"]），用于引导 AI 生产风格';
COMMENT ON COLUMN "project"."createdById"    IS '项目创建人 ID';
COMMENT ON COLUMN "project"."createdAt"      IS '项目创建时间';

-- ─────────────── project_member ───────────────
COMMENT ON TABLE "project_member" IS '项目成员关系。细粒度控制用户对某项目的访问/编辑权限，独立于组织角色。';
COMMENT ON COLUMN "project_member"."id"        IS 'CUID 主键';
COMMENT ON COLUMN "project_member"."projectId" IS '所属项目 ID';
COMMENT ON COLUMN "project_member"."userId"    IS '成员用户 ID';
COMMENT ON COLUMN "project_member"."role"      IS '项目内角色：owner（负责人）| admin（管理员）| editor（可编辑）| viewer（只读）';
COMMENT ON COLUMN "project_member"."createdAt" IS '加入项目时间';

-- ─────────────── audit_log ───────────────
COMMENT ON TABLE "audit_log" IS '操作审计日志（追加写入，永不修改删除）。记录组织内关键操作，用于安全审计和问题溯源。';
COMMENT ON COLUMN "audit_log"."id"             IS 'CUID 主键';
COMMENT ON COLUMN "audit_log"."organizationId" IS '所属组织 ID（审计按组织隔离）';
COMMENT ON COLUMN "audit_log"."actorId"        IS '操作人用户 ID';
COMMENT ON COLUMN "audit_log"."action"         IS '操作类型，格式 "<resource>.<verb>"，如 project.create | member.invite | billing.upgrade';
COMMENT ON COLUMN "audit_log"."targetType"     IS '被操作对象的类型（如 Project、Member、Invitation），可选';
COMMENT ON COLUMN "audit_log"."targetId"       IS '被操作对象的 ID，可选';
COMMENT ON COLUMN "audit_log"."metadata"       IS '操作详情，存储变更前后值或额外上下文（JSON）';
COMMENT ON COLUMN "audit_log"."createdAt"      IS '操作发生时间（写入后不可更改）';
