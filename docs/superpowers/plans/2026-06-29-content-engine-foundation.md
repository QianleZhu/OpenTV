# 内容引擎地基实现计划

> **给执行者：** 必用子技能：用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 按任务逐个实现本计划。步骤用复选框（`- [ ]`）语法跟踪。

**目标：** 为 Inspira 内容引擎搭好「数据模型 + 类型化节点目录」的地基——灵感卡、工作流定义/运行/节点状态、资产这几张 Prisma 表，加上构成 Agent↔引擎契约的代码级节点目录与图校验器。

**架构：** 五张新 Prisma 模型扩展现有的鉴权/项目基座。节点目录是代码注册表（不是数据库表）：端口类型 + 节点类型定义放在 `lib/workflow/node-catalog.ts`。`lib/workflow/graph.ts` 里的图校验器负责解析图的 JSON 结构，并对着目录逐边做类型校验。不含执行引擎、API 路由、前端、聊天持久化——那些是独立的后续计划。

**技术栈：** Next.js 16 · TypeScript · Prisma 6 / PostgreSQL · Zod · Vitest。

## 全局约束

- **只用 npm** —— 不要 pnpm；唯一锁文件是 `package-lock.json`。
- **改 `schema.prisma` 必加迁移**（CLAUDE.md）。
- **Schema 约定**（对照 `prisma/schema.prisma` 现有模型）：CUID 字符串主键 `@default(cuid())`；`@@map("snake_case")` 表名；`createdAt DateTime @default(now())` + `updatedAt DateTime @updatedAt`；软删除用 `deletedAt DateTime?`；每个模型和字段都要中文 `///` 注释；显式 `@@index`。
- **测试：** 与源码同目录 `*.test.ts`；用 `npm test`（vitest run）跑。风格参照 `lib/auth-security.test.ts`。
- **类型错误会导致构建失败** —— `npm run typecheck` 必须保持绿色。
- **开发数据库是 Docker 里的 PostgreSQL**（`docker exec postgres ...`），连接串见 `.env` 的 `DATABASE_URL`。
- **端口类型精确为：** `text · image · audio · video · structured`。
- **连接规则：** 一条边只有当源输出端口类型 **等于** 目标输入端口类型（严格相等）时才合法。

---

### 任务 1：Prisma 数据模型 + 迁移

新增五张内容引擎模型及其在 `Project`、`User` 上的反向关系，然后生成并应用迁移。

**文件：**
- 修改：`prisma/schema.prisma`（追加 5 个模型；给 `model Project` 和 `model User` 加反向关系）
- 创建（Prisma 自动生成）：`prisma/migrations/<timestamp>_content_engine/migration.sql`

**接口：**
- 消费：`prisma/schema.prisma` 里现有的 `User`、`Project` 模型。
- 产出：Prisma client 模型 `Inspiration`、`WorkflowDefinition`、`WorkflowRun`、`RunStep`、`Asset`（供后续 API/引擎计划使用，任务 2、3 不依赖）。

- [ ] **步骤 1：给现有 `Project` 模型加反向关系**

在 `prisma/schema.prisma` 的 `model Project` 内，紧挨现有的 `members ProjectMember[]` 一行加上：

```prisma
  inspirations        Inspiration[]
  workflowDefinitions WorkflowDefinition[]
  workflowRuns        WorkflowRun[]
  assets              Asset[]
```

- [ ] **步骤 2：给现有 `User` 模型加反向关系**

在 `prisma/schema.prisma` 的 `model User` 内，紧挨现有的 `auditLogs AuditLog[]` 一行加上：

```prisma
  createdInspirations        Inspiration[]
  createdWorkflowDefinitions WorkflowDefinition[]
  createdWorkflowRuns        WorkflowRun[]
  createdAssets              Asset[]
```

- [ ] **步骤 3：追加五个新模型**

加到 `prisma/schema.prisma` 末尾：

```prisma
// ─────────────── 内容引擎（灵感卡 / 工作流 / 资产）───────────────

/// 灵感卡 / 可复用输入包。
/// 内容的最小单元，也是喂给一次运行的输入。一次性内容可直接用 WorkflowRun.inputParams 内联，
/// 不必建卡；连续内容（系列短剧）用 Inspiration 并靠 hookIn/hookOut 串成系列。
model Inspiration {
  /// CUID 主键
  id String @id @default(cuid())

  /// 所属项目 ID
  projectId String

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  /// 集号，可空（弱连续内容如单条短视频为 null）
  episodeNumber Int?

  /// 同项目内排序序号
  orderIndex Int?

  /// 标题或主题句
  title String

  /// 主题（如"曹操赤壁决策"）
  theme String?

  /// 切入角度（如"从谋士视角"）
  angle String?

  /// 涉及角色列表（JSON 数组）
  characters Json?

  /// 承接上集的呼应（强连续内容使用，弱连续为 null）
  hookIn String?

  /// 留给下集的钩子（强连续内容使用，弱连续为 null）
  hookOut String?

  /// Agent 或用户的额外说明
  notes String?

  /// 状态：draft（草稿）| ready（就绪可生产）| archived（归档）
  status String @default("draft")

  /// 来源：agent_chat（对话产出）| user_manual（手动创建）| batch_plan（批量规划）
  source String @default("agent_chat")

  /// 软引用产出它的对话消息 ID（聊天表见独立 spec，此处不建外键）
  chatMessageId String?

  /// 创建人用户 ID
  createdById String

  createdBy User @relation(fields: [createdById], references: [id])

  /// 创建时间
  createdAt DateTime @default(now())

  /// 最后更新时间
  updatedAt DateTime @updatedAt

  /// 软删除时间戳，非 null 表示已删除，查询需过滤 deletedAt IS NULL
  deletedAt DateTime?

  runs   WorkflowRun[]
  assets Asset[]

  @@index([projectId, episodeNumber])
  @@index([projectId, status])
  @@index([createdById])
  @@map("inspiration")
}

/// 工作流定义。
/// 一张可复用的图（节点 + 连线，序列化为 JSON）。聊天会话与画布都绑定并 mutate 它，
/// graph 是单一事实源。端口类型校验在应用层对着节点目录注册表做，不靠数据库外键。
model WorkflowDefinition {
  /// CUID 主键
  id String @id @default(cuid())

  /// 所属项目 ID
  projectId String

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  /// 定义名称（如"漫剧风格"）
  name String

  /// 描述
  description String?

  /// 状态：draft（草稿）| active（启用）| archived（归档）
  status String @default("draft")

  /// 版本号，编辑递增便于回溯
  version Int @default(1)

  /// 图（节点 + 连线），ReactFlow/ComfyUI 风格序列化
  graph Json

  /// 创建人用户 ID
  createdById String

  createdBy User @relation(fields: [createdById], references: [id])

  /// 创建时间
  createdAt DateTime @default(now())

  /// 最后更新时间
  updatedAt DateTime @updatedAt

  /// 软删除时间戳
  deletedAt DateTime?

  runs WorkflowRun[]

  @@index([projectId, status])
  @@index([createdById])
  @@map("workflow_definition")
}

/// 工作流执行。
/// 一次「灵感卡 × 工作流」的生产，由用户手动触发（createdById 永远是 user，非 Agent 能力）。
model WorkflowRun {
  /// CUID 主键
  id String @id @default(cuid())

  /// 工作流定义 ID
  workflowDefinitionId String

  workflowDefinition WorkflowDefinition @relation(fields: [workflowDefinitionId], references: [id], onDelete: Cascade)

  /// 绑定的灵感卡 ID，可空（支持纯参数触发）
  inspirationId String?

  inspiration Inspiration? @relation(fields: [inspirationId], references: [id])

  /// 所属项目 ID（冗余，便于按项目查）
  projectId String

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  /// 状态：queued | running | paused | succeeded | failed | canceled
  status String @default("queued")

  /// 硬输入参数（JSON）；可内联字面值，也可引用资产库 Asset id
  inputParams Json

  /// 执行时锁定的图快照，定义后续变更不影响历史运行
  graphSnapshot Json

  /// 进度（步数或百分比）
  progress Int @default(0)

  /// 失败原因
  error String?

  /// 开始执行时间
  startedAt DateTime?

  /// 结束时间
  finishedAt DateTime?

  /// 触发运行的用户 ID
  createdById String

  createdBy User @relation(fields: [createdById], references: [id])

  /// 创建时间
  createdAt DateTime @default(now())

  /// 最后更新时间
  updatedAt DateTime @updatedAt

  steps          RunStep[]
  promotedAssets Asset[]

  @@index([workflowDefinitionId])
  @@index([projectId, status])
  @@index([inspirationId])
  @@index([createdById])
  @@map("workflow_run")
}

/// 节点执行状态 + 中间产物。
/// 每个节点一行，是断点续跑、单节点重跑、过程可观测的物理基础。
/// 中间产物默认只活在 output 字段，不进资产库，除非用户手动提升为 Asset。
model RunStep {
  /// CUID 主键
  id String @id @default(cuid())

  /// 所属运行 ID
  runId String

  run WorkflowRun @relation(fields: [runId], references: [id], onDelete: Cascade)

  /// 对应 graphSnapshot 中的节点 id
  nodeId String

  /// 节点类型（冗余）
  nodeType String

  /// 状态：pending | running | succeeded | failed | skipped
  status String @default("pending")

  /// 该节点入参（来自上游输出）
  input Json?

  /// 中间产物（含 storageKey / 文本 / 引用），运行作用域、自动可见
  output Json?

  /// 失败原因
  error String?

  /// 开始时间
  startedAt DateTime?

  /// 结束时间
  finishedAt DateTime?

  /// 创建时间
  createdAt DateTime @default(now())

  /// 最后更新时间
  updatedAt DateTime @updatedAt

  @@unique([runId, nodeId])
  @@index([runId])
  @@map("run_step")
}

/// 资产库。
/// 只装两种东西：用户上传的素材 + 被手动提升的运行产物。可被任意工作流消费
/// （如资产输入节点引用库中素材），是跨集物料连续性的载体。
model Asset {
  /// CUID 主键
  id String @id @default(cuid())

  /// 所属项目 ID（冗余，便于按项目查）
  projectId String

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  /// 类型：script | image | audio | video
  kind String

  /// 来源：upload（用户上传）| promoted（从运行提升）
  source String

  /// 关联灵感卡 ID，便于按集查产物
  inspirationId String?

  inspiration Inspiration? @relation(fields: [inspirationId], references: [id])

  /// 提升来源运行 ID（source=promoted 时）
  promotedFromRunId String?

  promotedFromRun WorkflowRun? @relation(fields: [promotedFromRunId], references: [id])

  /// 提升来源节点 ID（source=promoted 时）
  promotedFromNodeId String?

  /// OSS 对象 key
  storageKey String

  /// 公共或签名 URL
  url String?

  /// MIME 类型
  mimeType String?

  /// 文件字节数
  sizeBytes Int?

  /// 元数据（时长/分辨率等）
  meta Json?

  /// 创建人用户 ID
  createdById String

  createdBy User @relation(fields: [createdById], references: [id])

  /// 创建时间
  createdAt DateTime @default(now())

  /// 最后更新时间
  updatedAt DateTime @updatedAt

  /// 软删除时间戳
  deletedAt DateTime?

  @@index([projectId, kind])
  @@index([inspirationId])
  @@map("asset")
}
```

- [ ] **步骤 4：校验 schema**

运行：`npx prisma validate`
期望：`The schema at prisma/schema.prisma is valid 🚀`

如果报某个关系缺少对端字段，回头检查步骤 1–2 —— 每个关系两侧都要声明。

- [ ] **步骤 5：生成并应用迁移**

运行：`npx prisma migrate dev --name content_engine`
期望：Prisma 生成 `prisma/migrations/<timestamp>_content_engine/migration.sql`，应用它，并打印 `Your database is now in sync with your schema.`，同时重新生成 client。

如果卡在 `Timed out trying to acquire a postgres advisory lock`，说明有陈旧连接占着锁。清掉它再重跑：
```bash
docker exec postgres psql -U postgres -d inspira -c "SELECT pg_terminate_backend(pid) FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.locktype='advisory' AND a.datname='inspira';"
```

- [ ] **步骤 6：对着重新生成的 client 做类型检查**

运行：`npm run typecheck`
期望：无错误。

- [ ] **步骤 7：提交**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add content engine data model

Inspiration, WorkflowDefinition, WorkflowRun, RunStep, Asset tables per
docs/specs/2026-06-29-content-engine-design.md.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### 任务 2：端口类型 + 节点目录注册表

作为 Agent↔引擎契约的代码注册表：五个端口类型、一个连接兼容性检查、三大类节点的类型定义，以及查找/序列化辅助函数。

**文件：**
- 创建：`lib/workflow/node-catalog.ts`
- 测试：`lib/workflow/node-catalog.test.ts`

**接口：**
- 消费：无（叶子模块）。
- 产出：
  - `type PortType = "text" | "image" | "audio" | "video" | "structured"`
  - `const PORT_TYPES: readonly PortType[]`
  - `function isPortType(value: unknown): value is PortType`
  - `function canConnect(outputType: PortType, inputType: PortType): boolean`
  - `type PortSpec = { name: string; type: PortType; typeFromConfig?: string }`
  - `type ConfigField = { name: string; kind: "string" | "number" | "boolean" | "assetRef"; required?: boolean }`
  - `type NodeCategory = "structural" | "functional" | "extension"`
  - `type NodeTypeDef = { type: string; category: NodeCategory; label: string; inputs: PortSpec[]; outputs: PortSpec[]; configFields?: ConfigField[] }`
  - `const NODE_CATALOG: NodeTypeDef[]`
  - `function getNodeType(type: string): NodeTypeDef | undefined`
  - `function serializeCatalog(): NodeTypeDef[]`
  - `function resolvePortType(spec: PortSpec, config?: Record<string, unknown>): PortType`

- [ ] **步骤 1：写会失败的测试**

创建 `lib/workflow/node-catalog.test.ts`：

```ts
import { describe, expect, it } from "vitest"
import {
  canConnect,
  getNodeType,
  isPortType,
  NODE_CATALOG,
  PORT_TYPES,
  resolvePortType,
  serializeCatalog,
} from "./node-catalog"

describe("port types", () => {
  it("exposes exactly the five port types", () => {
    expect([...PORT_TYPES]).toEqual([
      "text",
      "image",
      "audio",
      "video",
      "structured",
    ])
  })

  it("guards unknown values", () => {
    expect(isPortType("image")).toBe(true)
    expect(isPortType("gif")).toBe(false)
    expect(isPortType(42)).toBe(false)
  })
})

describe("canConnect", () => {
  it("accepts matching port types", () => {
    expect(canConnect("image", "image")).toBe(true)
  })

  it("rejects mismatched port types", () => {
    expect(canConnect("image", "video")).toBe(false)
  })
})

describe("NODE_CATALOG", () => {
  it("includes the structural, functional and extension nodes", () => {
    const types = NODE_CATALOG.map((n) => n.type)
    expect(types).toContain("inspiration_input")
    expect(types).toContain("asset_input")
    expect(types).toContain("publish")
    expect(types).toContain("generate_image")
    expect(types).toContain("interface")
    expect(types).toContain("agent")
  })

  it("uses only valid port types on every port", () => {
    for (const node of NODE_CATALOG) {
      for (const port of [...node.inputs, ...node.outputs]) {
        expect(isPortType(port.type)).toBe(true)
      }
    }
  })

  it("has unique node type ids", () => {
    const types = NODE_CATALOG.map((n) => n.type)
    expect(new Set(types).size).toBe(types.length)
  })
})

describe("getNodeType", () => {
  it("finds a known node", () => {
    expect(getNodeType("generate_image")?.label).toBe("生图")
  })

  it("returns undefined for an unknown node", () => {
    expect(getNodeType("nope")).toBeUndefined()
  })
})

describe("serializeCatalog", () => {
  it("returns a JSON-safe snapshot of the catalog", () => {
    const serialized = serializeCatalog()
    expect(serialized).toEqual(JSON.parse(JSON.stringify(NODE_CATALOG)))
  })
})

describe("resolvePortType", () => {
  it("returns the static type when no config override applies", () => {
    expect(resolvePortType({ name: "image", type: "image" })).toBe("image")
  })

  it("reads the type from config when typeFromConfig is set", () => {
    const spec = { name: "asset", type: "image" as const, typeFromConfig: "kind" }
    expect(resolvePortType(spec, { kind: "audio" })).toBe("audio")
  })

  it("falls back to the static type when the config value is invalid", () => {
    const spec = { name: "asset", type: "image" as const, typeFromConfig: "kind" }
    expect(resolvePortType(spec, { kind: "gif" })).toBe("image")
  })
})
```

- [ ] **步骤 2：跑测试确认失败**

运行：`npm test -- node-catalog`
期望：失败 —— `Cannot find module './node-catalog'`。

- [ ] **步骤 3：实现目录**

创建 `lib/workflow/node-catalog.ts`：

```ts
// 节点目录：Agent 与执行引擎之间的共享类型契约。
// 节点类型是平台预定义的固定库，放在代码里（不入库）：版本随代码受控，
// 加节点无需数据库迁移，Agent 直接读序列化后的目录。

export const PORT_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "structured",
] as const

export type PortType = (typeof PORT_TYPES)[number]

export function isPortType(value: unknown): value is PortType {
  return (
    typeof value === "string" &&
    (PORT_TYPES as readonly string[]).includes(value)
  )
}

/// 连接规则：上游输出类型必须等于下游输入类型（严格相等）。
export function canConnect(outputType: PortType, inputType: PortType): boolean {
  return outputType === inputType
}

export type PortSpec = {
  name: string
  type: PortType
  /// 端口类型可由该名称的 config 字段动态覆盖（如资产输入节点按 kind 决定输出类型）
  typeFromConfig?: string
}

export type ConfigField = {
  name: string
  kind: "string" | "number" | "boolean" | "assetRef"
  required?: boolean
}

export type NodeCategory = "structural" | "functional" | "extension"

export type NodeTypeDef = {
  type: string
  category: NodeCategory
  label: string
  inputs: PortSpec[]
  outputs: PortSpec[]
  configFields?: ConfigField[]
}

export const NODE_CATALOG: NodeTypeDef[] = [
  // ── 结构节点 ──
  {
    type: "inspiration_input",
    category: "structural",
    label: "灵感入口",
    inputs: [],
    outputs: [{ name: "spec", type: "structured" }],
  },
  {
    type: "asset_input",
    category: "structural",
    label: "资产输入",
    inputs: [],
    // 输出类型由 kind 配置（image/audio/video）动态决定；image 为默认兜底
    outputs: [{ name: "asset", type: "image", typeFromConfig: "kind" }],
    configFields: [
      { name: "assetId", kind: "assetRef", required: true },
      { name: "kind", kind: "string", required: true },
    ],
  },
  {
    type: "publish",
    category: "structural",
    label: "发布",
    inputs: [{ name: "video", type: "video" }],
    outputs: [],
  },

  // ── 功能节点（固定库）──
  {
    type: "script",
    category: "functional",
    label: "文案",
    inputs: [{ name: "spec", type: "structured" }],
    outputs: [{ name: "text", type: "text" }],
  },
  {
    type: "generate_image",
    category: "functional",
    label: "生图",
    inputs: [{ name: "prompt", type: "text" }],
    outputs: [{ name: "image", type: "image" }],
  },
  {
    type: "generate_video",
    category: "functional",
    label: "生视频",
    inputs: [{ name: "image", type: "image" }],
    outputs: [{ name: "video", type: "video" }],
  },
  {
    type: "tts",
    category: "functional",
    label: "配音",
    inputs: [{ name: "text", type: "text" }],
    outputs: [{ name: "audio", type: "audio" }],
  },
  {
    type: "filter",
    category: "functional",
    label: "滤镜",
    inputs: [{ name: "image", type: "image" }],
    outputs: [{ name: "image", type: "image" }],
  },
  {
    type: "compose",
    category: "functional",
    label: "剪辑合成",
    inputs: [
      { name: "image", type: "image" },
      { name: "audio", type: "audio" },
      { name: "video", type: "video" },
    ],
    outputs: [{ name: "video", type: "video" }],
  },

  // ── 扩展节点（逃生口）──
  {
    type: "interface",
    category: "extension",
    label: "Interface",
    inputs: [],
    outputs: [{ name: "data", type: "structured" }],
    configFields: [
      { name: "url", kind: "string", required: true },
      { name: "method", kind: "string" },
    ],
  },
  {
    type: "agent",
    category: "extension",
    label: "Agent",
    inputs: [{ name: "input", type: "structured" }],
    outputs: [{ name: "output", type: "structured" }],
    configFields: [
      { name: "prompt", kind: "string", required: true },
      { name: "temperature", kind: "number" },
    ],
  },
]

const catalogByType = new Map(NODE_CATALOG.map((node) => [node.type, node]))

export function getNodeType(type: string): NodeTypeDef | undefined {
  return catalogByType.get(type)
}

/// 序列化目录供 Agent 读取（NODE_CATALOG 已是 JSON 安全结构）。
export function serializeCatalog(): NodeTypeDef[] {
  return NODE_CATALOG
}

/// 解析端口的有效类型：若声明了 typeFromConfig 且 config 给出合法 PortType 则用之，否则用静态 type。
export function resolvePortType(
  spec: PortSpec,
  config?: Record<string, unknown>,
): PortType {
  if (spec.typeFromConfig && config) {
    const candidate = config[spec.typeFromConfig]
    if (isPortType(candidate)) return candidate
  }
  return spec.type
}
```

- [ ] **步骤 4：跑测试确认通过**

运行：`npm test -- node-catalog`
期望：通过（所有 describe 块绿色）。

- [ ] **步骤 5：提交**

```bash
git add lib/workflow/node-catalog.ts lib/workflow/node-catalog.test.ts
git commit -m "feat: add workflow node catalog and port types

Code registry of port types, connection rule, and node-type definitions
(structural/functional/extension) — the Agent-engine contract.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### 任务 3：图 Schema + 连接校验器

定义工作流图的 JSON 结构（节点 + 连线），以及一个对着节点目录逐边做类型校验的校验器。这是画布和 Agent 都要遵守的规则。

**文件：**
- 创建：`lib/workflow/graph.ts`
- 测试：`lib/workflow/graph.test.ts`

**接口：**
- 消费任务 2 的：`getNodeType`、`resolvePortType`、`canConnect`、`PortType`。
- 产出：
  - `workflowGraphSchema`（zod）、`type WorkflowGraph`、`type GraphNode`、`type GraphEdge`
  - `type GraphValidationResult = { ok: true } | { ok: false; errors: string[] }`
  - `function validateGraph(graph: WorkflowGraph): GraphValidationResult`

- [ ] **步骤 1：写会失败的测试**

创建 `lib/workflow/graph.test.ts`：

```ts
import { describe, expect, it } from "vitest"
import { validateGraph, workflowGraphSchema, type WorkflowGraph } from "./graph"

function graph(partial: Partial<WorkflowGraph>): WorkflowGraph {
  return { nodes: [], edges: [], ...partial }
}

describe("workflowGraphSchema", () => {
  it("parses a structurally valid graph", () => {
    const parsed = workflowGraphSchema.parse({
      nodes: [{ id: "n1", type: "script" }],
      edges: [],
    })
    expect(parsed.nodes).toHaveLength(1)
  })

  it("rejects an edge missing its ports", () => {
    expect(() =>
      workflowGraphSchema.parse({
        nodes: [],
        edges: [{ id: "e1", source: "a", target: "b" }],
      }),
    ).toThrow()
  })
})

describe("validateGraph", () => {
  it("accepts a type-matching pipeline", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "generate_image" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "text",
            target: "n2",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result).toEqual({ ok: true })
  })

  it("rejects an unknown node type", () => {
    const result = validateGraph(
      graph({ nodes: [{ id: "n1", type: "teleport" }] }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("teleport"))).toBe(true)
    }
  })

  it("rejects an edge whose port types do not match", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "generate_image" },
          { id: "n2", type: "tts" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "image",
            target: "n2",
            targetPort: "text",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("e1"))).toBe(true)
    }
  })

  it("rejects an edge referencing a missing node", () => {
    const result = validateGraph(
      graph({
        nodes: [{ id: "n1", type: "script" }],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "text",
            target: "ghost",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("ghost"))).toBe(true)
    }
  })

  it("rejects an edge referencing a port the node does not declare", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "generate_image" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "nope",
            target: "n2",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("nope"))).toBe(true)
    }
  })

  it("resolves a config-driven port type for the asset input node", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "asset_input", config: { assetId: "a1", kind: "audio" } },
          { id: "n2", type: "tts" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "asset",
            target: "n2",
            targetPort: "text",
          },
        ],
      }),
    )
    // asset outputs audio (from kind), tts.text expects text → mismatch
    expect(result.ok).toBe(false)
  })
})
```

- [ ] **步骤 2：跑测试确认失败**

运行：`npm test -- graph`
期望：失败 —— `Cannot find module './graph'`。

- [ ] **步骤 3：实现图 schema 和校验器**

创建 `lib/workflow/graph.ts`：

```ts
import { z } from "zod"
import { canConnect, getNodeType, resolvePortType } from "./node-catalog"

export const graphNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  config: z.record(z.string(), z.unknown()).optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
})

export const graphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  sourcePort: z.string().min(1),
  target: z.string().min(1),
  targetPort: z.string().min(1),
})

export const workflowGraphSchema = z.object({
  nodes: z.array(graphNodeSchema),
  edges: z.array(graphEdgeSchema),
})

export type GraphNode = z.infer<typeof graphNodeSchema>
export type GraphEdge = z.infer<typeof graphEdgeSchema>
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>

export type GraphValidationResult =
  | { ok: true }
  | { ok: false; errors: string[] }

/// 语义校验：节点类型存在、边引用的节点/端口存在、上下游端口类型匹配。
/// 端口类型校验在应用层对着节点目录注册表做，不靠数据库外键。
export function validateGraph(graph: WorkflowGraph): GraphValidationResult {
  const errors: string[] = []
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))

  for (const node of graph.nodes) {
    if (!getNodeType(node.type)) {
      errors.push(`节点 ${node.id} 使用了未知节点类型 "${node.type}"`)
    }
  }

  for (const edge of graph.edges) {
    const sourceNode = nodeById.get(edge.source)
    const targetNode = nodeById.get(edge.target)
    if (!sourceNode) {
      errors.push(`连线 ${edge.id} 的源节点 "${edge.source}" 不存在`)
      continue
    }
    if (!targetNode) {
      errors.push(`连线 ${edge.id} 的目标节点 "${edge.target}" 不存在`)
      continue
    }

    const sourceDef = getNodeType(sourceNode.type)
    const targetDef = getNodeType(targetNode.type)
    if (!sourceDef || !targetDef) continue // 未知类型已在上面报过

    const outPort = sourceDef.outputs.find((p) => p.name === edge.sourcePort)
    const inPort = targetDef.inputs.find((p) => p.name === edge.targetPort)
    if (!outPort) {
      errors.push(
        `连线 ${edge.id} 的源端口 "${edge.sourcePort}" 在节点 ${edge.source} 上不存在`,
      )
      continue
    }
    if (!inPort) {
      errors.push(
        `连线 ${edge.id} 的目标端口 "${edge.targetPort}" 在节点 ${edge.target} 上不存在`,
      )
      continue
    }

    const outType = resolvePortType(outPort, sourceNode.config)
    const inType = resolvePortType(inPort, targetNode.config)
    if (!canConnect(outType, inType)) {
      errors.push(
        `连线 ${edge.id} 类型不匹配：${outType} → ${inType}`,
      )
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors }
}
```

- [ ] **步骤 4：跑测试确认通过**

运行：`npm test -- graph`
期望：通过。

- [ ] **步骤 5：跑完整质量门禁**

运行：`npm test && npm run typecheck && npm run lint`
期望：全绿。

- [ ] **步骤 6：提交**

```bash
git add lib/workflow/graph.ts lib/workflow/graph.test.ts
git commit -m "feat: add workflow graph schema and connection validator

Zod shape for nodes/edges plus validateGraph, which type-checks every
edge against the node catalog (the rule the canvas and Agent obey).

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## 自查

**Spec 覆盖**（对照 `docs/specs/2026-06-29-content-engine-design.md`）：
- §4.2 Inspiration → 任务 1 模型 ✓
- §4.3 WorkflowDefinition → 任务 1 模型 ✓
- §4.4 WorkflowRun（手动触发、快照、inputParams 含 Asset 引用）→ 任务 1 模型 + 注释 ✓
- §4.5 RunStep（逐节点状态、中间产物）→ 任务 1 模型 ✓
- §4.6 Asset（上传 + 提升、跨工作流）→ 任务 1 模型 ✓
- §3 节点目录（代码注册表、三大类、端口类型）→ 任务 2 ✓
- §2.3 类型化端口连接规则 → 任务 2 `canConnect` + 任务 3 `validateGraph` ✓
- §2.4 / D7 资产输入节点 + config 动态端口类型 → 任务 2 `asset_input` + `resolvePortType`，任务 3 测试 ✓
- §5 D1（目录在代码）→ 任务 2 ✓；D2（图存 JSON）→ 任务 1 `graph Json` + 任务 3 schema ✓；D3（快照 + RunStep）→ 任务 1 ✓
- §6 范围外（聊天持久化、同步机制、执行引擎）→ 正确排除；`chatMessageId` 为可空纯字符串 ✓
- §7 迁移顺序 → 任务 1→2→3 ✓

**占位扫描：** 无 —— 每个步骤都是具体代码或精确命令。

**类型一致性：** `PortType`、`PortSpec`、`resolvePortType`、`canConnect`、`getNodeType` 在任务 2（产出）与任务 3（消费）之间命名一致。`WorkflowGraph`/`GraphNode`/`GraphEdge` 在 schema 与测试间一致。Prisma 关系对（任务 1）两侧都已声明。

无遗漏。
