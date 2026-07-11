# Inspira · 项目数据真实化设计

> 状态：已批准
> 日期：2026-07-11
> 范围：workspace 项目列表 / 新建项目 / 项目工作区身份数据，从 `lib/app-data.ts` mock 迁移到真实 PostgreSQL。
> 关联：[2026-06-29-content-engine-design.md](./2026-06-29-content-engine-design.md)（内容引擎表已落库，本设计为其提供真实的 `projectId` 落点）。

---

## 1. 目标

`/workspace` 与 `projects/[id]` 的项目**身份数据**（名称、简介、封面、状态、标签）接真实数据库。
子页面内容（chat/workflow/assets 等 mock）**不在本次范围**——那是工作流 API 与聊天持久化的活。

## 2. 已确认的决策

| # | 决策 | 说明 |
|---|---|---|
| D1 | 封面走**预置封面池** | `project` 表加 `cover` 字段，创建时随机选一张预置图；上传自定义封面以后复用头像管线 |
| D2 | 卡片**不显示**集数/灵感数 | 该展示设计未定稿；顶部统计条只留「项目数/进行中」（从列表真算） |
| D3 | **服务端读 + API 写** | 页面 Server Component 直接 Prisma 查；新建走 `POST /api/projects`；与 account 页现有模式一致 |

## 3. 变更清单

### 3.1 Schema（+迁移）

`model Project` 增加两个可空字段：

- `topic String?` —— 一句话题材方向
- `cover String?` —— 预置封面路径

### 3.2 `lib/active-org.ts`（新）

解析当前用户的「活跃组织」：session 的 `activeOrganizationId`（须校验成员资格）→
回退个人组织（`slug = personal-<userId>`）。查询逻辑注入数据库接口，配单元测试
（风格照 `lib/user-provisioning.test.ts`）。

### 3.3 `lib/projects.ts`（新）

- `createProjectSchema`（zod）：`name` 1–60 字符必填、`topic` ≤200 可选（均 trim）
- `PRESET_COVERS` 预置封面池 + `pickCover()`
- slug 生成：复用 `user-provisioning` 的 normalize 思路；中文 normalize 后为空则
  回退 `p-<userId 后缀>`；同组织唯一冲突（P2002）时依次尝试候选
- 配单元测试

### 3.4 `POST /api/projects`（新）

`requireSession` → 解析活跃组织（403 若无）→ zod 校验（400）→ 创建项目
（status=draft、随机预置封面、slug 候选重试）→ 写 `AuditLog`（`project.create`）→
返回 `{ id, name }`。

### 3.5 workspace 改造

- `app/(app)/workspace/page.tsx` → Server Component：session → 活跃组织 →
  Prisma 查项目（`deletedAt: null`，`updatedAt` 倒序）→ 传给视图组件
- `components/app/workspace-view.tsx`（新，client）：筛选/搜索/新建对话框等交互，
  从现 page.tsx 迁移
- `components/app/project-card.tsx`：类型改为服务端传入的真实形状
  （`id/name/topic/cover/status/styleTags/updatedAt`），移除集数/灵感数一行
- `lib/app-data.ts` 的 `PROJECTS` 不再被 workspace 引用（billing 等其他 mock 不动）

### 3.6 新建对话框接真实 API

`components/app/create-project-dialog.tsx`：提交改为 `POST /api/projects`，
成功后 `router.push(/projects/<id>)`（「创建并进入」名副其实）；失败展示错误文案。

### 3.7 项目工作区 layout

`app/projects/[id]/layout.tsx`：Prisma 查真实项目并校验访问权
（项目属于用户所属组织）；不存在或无权 → `notFound()`。头部显示真实项目名。
子页面继续走 `lib/project-data.ts` mock（其 `getProject` 对未知 id 兜底返回
演示项目，故新建项目的子页面仍可演示）。

## 4. 显式边界（本次不做）

- 项目编辑/删除/状态流转 UI
- 子页面（chat/knowledge/workflow/assets/mcp/team）真实化
- 封面上传、市场/克隆、多组织切换 UI
- 统计数（集数/灵感数）展示

## 5. 测试与验收

- 单测：active-org 解析、slug 生成/冲突重试、zod 校验
- 全量门禁：`npm test` + `typecheck` + `lint` + `npm run build`
- 手动 smoke：登录 → workspace 列表（空态/有数据）→ 新建 → 跳转项目页 →
  刷新后仍在列表 → 未登录访问被重定向
