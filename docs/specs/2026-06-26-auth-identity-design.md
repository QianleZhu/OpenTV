# Inspira · 身份与鉴权基座 设计文档

> 范围:**真实登录/注册 + 多方式登录互绑到同一用户 + 组织/工作区 + 项目 + 角色权限 + 团队协作**。
> 不含:AI 工作流引擎、灵感库/资产/市场的真实化、支付接入(这些是后续独立 spec)。本设计的 schema 为它们预留外键根。
> 状态:待评审 · 最后更新 2026-06-26

---

## 1. 决策摘要

| 维度 | 决定 |
|---|---|
| 部署形态 | Next.js 全栈(App Router Route Handlers),鉴权不另起独立后端 |
| 鉴权框架 | **better-auth**(自托管) |
| ORM / 数据库 | **Prisma + PostgreSQL** |
| 邮件 | **Resend**(验证 / 找回密码) |
| 会话 | better-auth **数据库会话 + Cookie**,session 带 `activeOrganizationId` |
| 登录方式 | 邮箱密码 + Google + GitHub(现做);**微信预留槽位**,认证下来再接 |
| 账号模型 | 一个 `user` 可绑定多个 `account`(不同 provider),**都指向同一用户** |
| 协作层级 | **组织/工作区 + 项目** 两层 |
| 计费 | **个人 = 只有自己的组织;团队 = 多人组织**,两者都能计费 + 审计(统一为 `organization`) |

---

## 2. 架构与代码落点

```
lib/auth.ts              better-auth 服务端实例(providers、organization 插件、prisma adapter)
lib/auth-client.ts       客户端(signIn/signUp/useSession/linkSocial…)
lib/db.ts                Prisma client 单例
lib/permissions.ts       集中式 can(user, action, resource) 权限判定
app/api/auth/[...all]/   better-auth Route Handler(所有鉴权端点)
prisma/schema.prisma     数据库表
middleware.ts            保护 (app) / projects 路由,未登录跳 /login
```

`lib/*.ts` 的 mock(`CURRENT_USER`、`MEMBERS`…)逐步被真实查询替换。

**环境变量**:`DATABASE_URL`、`BETTER_AUTH_SECRET`、`BETTER_AUTH_URL`、`GOOGLE_CLIENT_ID/SECRET`、`GITHUB_CLIENT_ID/SECRET`、`RESEND_API_KEY`、(将来)`WECHAT_APP_ID/SECRET`。

---

## 3. 数据库表

### A. 身份与鉴权(better-auth 标准表)

- **`user`** — `id, name, email(uniq), emailVerified(bool), image, handle(uniq), createdAt, updatedAt`
- **`account`** ⭐ 多登录互绑核心 — `id, userId→user, providerId('credential'|'google'|'github'|'wechat'), accountId, accessToken, refreshToken, idToken, scope, password(仅 credential), createdAt`;唯一约束 `(providerId, accountId)`。一个 user 可有多行 → 邮箱/Google/GitHub/微信都指向同一 user。
- **`session`** — `id, userId, token(uniq), expiresAt, ipAddress, userAgent, activeOrganizationId→organization?`
- **`verification`** — `id, identifier, value, expiresAt`(邮箱验证 / 找回密码 token)

### B. 组织 / 工作区(better-auth organization 插件;计费 + 审计挂这层)

- **`organization`** — `id, name, slug(uniq), logo, type('personal'|'team'), plan, credits, createdAt`
- **`member`** — `id, organizationId→organization, userId→user, role('owner'|'admin'|'member'), createdAt`;唯一 `(organizationId, userId)`
- **`invitation`** — `id, organizationId, email, role, status('pending'|'accepted'|'expired'), inviterId→user, expiresAt`
- **`audit_log`** — `id, organizationId, actorId→user, action, targetType, targetId, metadata(jsonb), createdAt`(团队计费/协作可追溯)

### C. 项目 / 内容线(自建,FK 指向组织)

- **`project`** — `id, organizationId→organization, name, slug, status('active'|'draft'|'paused'), styleTags(string[]), createdBy→user, createdAt`;唯一 `(organizationId, slug)`
- **`project_member`** — `id, projectId→project, userId→user, role('owner'|'admin'|'editor'|'viewer'), createdAt`;唯一 `(projectId, userId)`

> 业务表(灵感库 / 工作流运行 / 资产 / 市场)本设计不建,但将来都挂 `projectId / organizationId`。

---

## 4. 个人 vs 团队(统一为组织)

- 注册时**自动建个人组织**(`type='personal'`,slug 用 handle,本人为 `owner`)。个人用户全程只用它,不出现团队 UI;计费/积分/审计都在这个组织上 → **个人套餐**。
- 团队按需**创建组织**(`type='team'`):多成员、共享项目、独立计费 + 独立审计 → **组织套餐**。
- **项目永远有 `organizationId`**(个人组织或团队组织),代码只有一条路径。
- 后期定价:personal plan(挂个人组织)vs team plan(挂团队组织)。

---

## 5. 角色权限(RBAC)

**组织角色** `member.role`:
- `owner` — 计费、删除/转让组织、管全部成员与项目
- `admin` — 邀请/移除成员、建删项目、管项目成员;不碰计费、不能删组织
- `member` — 进入被授权的项目

**项目角色** `project_member.role`:
- `owner` 全权+删除 · `admin` 管成员/设置 · `editor` 编辑内容 · `viewer` 只读

**有效权限** = 组织角色 ∪ 项目角色。组织 `owner/admin` 默认可进本组织所有项目;`member` 只能进被加入的项目并按项目角色。个人组织里只有本人(全 owner),权限对其透明。

**实现**:服务端 `lib/permissions.ts` 的 `can(user, action, resource)` 统一判定;所有 Route Handler / Server Action 调用;前端只做显隐,不做判定。

---

## 6. 登录 / 互绑流程

1. **邮箱注册** → 建 `user` + 个人组织(owner) → 发验证邮件。
2. **邮箱登录** → 校验 `account(credential)` 密码。
3. **Google/GitHub 登录** → 回调:该 provider 已绑某 user 则登录;否则邮箱已验证且匹配现有 user 则**自动 link**;否则建新 user + 个人组织。
4. **账号互绑**(`/account`)→ 已登录点"绑定 X" → `linkSocial` → `account` 加一行、同 `userId`;可解绑(**至少保留一种登录方式**)。
5. **微信(预留)** → `providerId='wechat'` 自定义 OAuth provider;认证下来填 appid/secret 即接,模型不变。
6. **会话** → DB session + Cookie;`activeOrganizationId` 默认个人组织;顶栏可切工作区。
7. **中间件** → `(app)`、`projects` 要求有效 session,否则跳 `/login`。

**身份合并**:按已验证邮箱合并到同一 `userId`(可配为需手动确认以防钓鱼)。

---

## 7. 落地分期

- **P0 · 基建** — 装 better-auth + Prisma + pg + Resend;起 PostgreSQL;`schema` + 首次 migrate;`lib/auth*.ts`、`api/auth`、`db.ts`、env。
- **P1 · 邮箱 + 会话 + 路由保护** — 注册/登录/验证/找回;`middleware`;接真 `/login` `/register`;注册建个人组织;替换 `CURRENT_USER`。
- **P2 · Social + 互绑** — Google/GitHub;`/account` 绑定/解绑;邮箱合并。
- **P3 · 组织 + 项目 + RBAC** — organization 插件;团队创建/邀请/成员;`project` / `project_member` + `can()`;`team` 页接真;工作区切换。
- **P4 · 微信** — 认证下来接 `wechat` provider + 绑定 UI。
- **P5(后续独立 spec)** — 计费/积分/审计接真;其余 `lib/*.ts` mock 迁 DB。

---

## 8. 测试要点

- 单元:`can()` 权限矩阵(组织角色 × 项目角色 × 动作)。
- 集成:注册建个人组织、邮箱验证、social 回调建/合并 user、互绑与解绑(保底一种登录)、邀请加入团队、跨组织数据隔离。
- 中间件:未登录跳转、过期会话、切换 `activeOrganizationId` 后的数据范围。
- 安全:邮箱合并的钓鱼防护、解绑最后一种登录的拦截、组织数据越权访问拦截。
