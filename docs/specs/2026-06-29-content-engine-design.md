# Inspira · 内容引擎数据模型设计

> 状态：设计稿（待评审）
> 日期：2026-06-29
> 范围：灵感卡 / 工作流定义 / 运行 / 节点状态 / 资产 的数据模型与核心契约。
> 关联：产品理念见 [features-and-todo.md「产品核心模型」](../features-and-todo.md)；
> 身份与项目基座见 [2026-06-26-auth-identity-design.md](./2026-06-26-auth-identity-design.md)。

---

## 1. 目标与背景

把当前停留在 `lib/*-data.ts` mock 的「内容生产」核心，落成真实的 PostgreSQL/Prisma 数据模型。
这是后续策划层（Agent）与制作层（工作流引擎）所有功能的地基。

本设计要回答的核心问题：**面对差异极大的 AI 视频创作者（长篇连续漫剧 vs 单条抖音科普），
如何用同一套数据模型兼容？**

结论：**差异是数据，不是代码。** 连续性是字段是否为空；交付风格是不同的工作流；
创作者差异是项目里的不同上下文。同一套表，不同的数据填充。

---

## 2. 核心心智模型

### 2.1 Agent 是工作流的「共同作者」

Agent 对话的唯一职责是**搭建工作流**，而不是直接产出内容。

```
        ┌─────────────── 同一张图（单一事实源）───────────────┐
        │                                                      │
   [聊天视图]  Agent 实时增删改节点/连线  ◄──双向同步──►  [画布视图]  用户手动拖拽
        │                                                      │
        └──────────────────────┬───────────────────────────────┘
                               │ 用户手动点击「运行」（Agent 不能触发）
                               ▼
                          WorkflowRun
                               ├─ RunStep[] ── 中间产物，实时可见，挂在这次运行上
                               └─ 用户手动「保存到资产库」
                                          ▼
                                    Asset（资产库）── 可被其他工作流消费
```

四条不可动摇的约束：

1. **聊天与画布是同一张图的两个视图。** `WorkflowDefinition.graph` 是单一事实源；
   Agent 的工具调用与用户的手动编辑都写它。
2. **运行只能由用户手动触发。** Agent 负责「搭」，不负责「跑」。创建 `WorkflowRun`
   是用户动作，不在 Agent 的工具能力范围内。
3. **中间产物默认挂在运行上。** 每个节点的产出记录在 `RunStep`，运行作用域、实时可见，
   但**不自动进资产库**。
4. **资产库需手动提升。** 用户挑中某个产物或中间产物「保存」，它才成为可跨工作流复用的
   `Asset`。

### 2.2 Project = 一个社交媒体账号

一个 `Project`（已存在于 auth 基座）对应一个垂直领域账号（如「漫剧」「知识科普」）。
账号自身沉淀知识库、MCP 工具、Skills、编排风格、记忆。同一账号可有多条不同风格的交付管线
（`WorkflowDefinition`），但所有产物最终都指向这个账号的内容定位。

### 2.3 Workflow = 端口类型校验的图（ComfyUI 范式）

工作流是一张**有类型约束的有向图**，保证「模板可复用、过程可观测、逻辑稳定」。

- **端口类型**（在边上流动的数据）：`text` · `image` · `audio` · `video` · `structured`
- **连接规则**：上游输出类型必须匹配下游输入类型（如 `image → image`），否则不可连。
- 这套类型系统是 **Agent 与执行引擎之间的共享语言** —— Agent 不是瞎拼节点，而是做类型匹配的
  图推理；引擎按同一份类型契约执行。

### 2.4 系列内容与跨工作流信息互通

**一个工作流 = 一集的「生产配方」，跑 N 次。** 一个 `WorkflowDefinition`（如「短剧风格」）
是一份可复用的配方，每集运行一次（一次 `WorkflowRun`）。

- **一次运行的产出** = 一集成片（最终 `Asset`）+ 各节点的中间产物（`RunStep.output`）。
- **整个系列** = 该 project 下所有运行/灵感卡的集合（靠 `episodeNumber` 排序），
  不是某一个单一产物。MVP 不引入独立的 Series 表，`Project + episodeNumber` 即可表达系列。

**核心原则：跨集/跨工作流的信息永远走「输入」，节点保持纯净。**
一旦允许节点偷偷去读别的运行/别的集的数据，工作流就不再是确定性流水线 —— 同样的输入会因外部
状态变化而产出不同结果，可观测与可复现全部崩塌。因此普通功能节点严格遵守「固定输入 → 固定输出」。

跨集信息通过两条**输入通道**流入：

| 通道 | 承载什么 | 例子 |
|---|---|---|
| **Inspiration 卡**（创意连续性） | 软信息：本集主题、出场角色、`hookIn`（呼应上集）、`hookOut`（留给下集） | 第 5 集 `hookIn` =「第 4 集结尾的粮草悬念」 |
| **Asset 资产库**（物料连续性） | 硬素材：角色图、固定音色、片头片尾、风格参考 | 每集引用同一张「曹操」角色图，保证人物一致 |

「第 2 集开头回顾第 1 集结尾片段」这类需求**同样走输入**：把第 1 集结尾片段从运行里手动提升为
`Asset`，再在第 2 集的 `inputParams` 中引用它。无需节点去偷读别的运行。

**唯一例外**是两个逃生口节点（Interface / Agent）：它们本就被设计为可对外触达，但这是
**显式声明**的能力，不是普通功能节点的隐藏行为。

---

## 3. 节点目录（Node Catalog）

### 3.1 放代码，不放数据库

节点类型是平台预定义的固定库，放在 TS 注册表中（端口类型 + 配置规格），不入库。理由：

- 版本随代码受控，加节点无需数据库迁移。
- Agent 直接读序列化后的目录作为「能造出什么」的上下文。
- 数据库只存**节点实例**（在 `graph` JSON 里），不存类型定义。

### 3.2 三类节点

| 类别 | 节点举例 | 输入 → 输出 | 作用 |
|---|---|---|---|
| 结构节点 | 灵感入口 / **资产输入** / 发布 | — → structured ／ Asset 引用 → image·audio·video ／ video → — | 图的起点（含从资产库取素材）与终点 |
| 功能节点（固定库） | 文案 / 生图 / 生视频 / 配音 / 滤镜 / 剪辑合成 | text/image/audio/video 间转换 | 稳定、可观测的标准能力 |
| 扩展节点（逃生口） | **Interface**（调外部 API）／ **Agent**（配提示词/温度/MCP） | config ／ 灵活端口 | 在固定库之上保留无限扩展性 |

**资产输入节点**是「跨集物料连续性」的图上落点：它引用资产库里某个 `Asset` id，把素材
（角色图、固定音色、片头片尾等）显式地喂进管线——让"从库里取素材"成为图上可见、可复现的一步，
而非节点隐藏行为。

设计哲学：**固定库保稳定，Interface + Agent 两个节点保扩展** —— 在规则下最大化定制，
不另造插件体系。

### 3.3 注册表形态（示意，非最终代码）

```ts
// lib/workflow/node-catalog.ts （示意）
export type PortType = "text" | "image" | "audio" | "video" | "structured"

export type NodeTypeDef = {
  type: string                 // 唯一标识，如 "generate_image"
  category: "structural" | "functional" | "extension"
  label: string
  inputs: { name: string; type: PortType }[]
  outputs: { name: string; type: PortType }[]
  configSchema?: unknown       // zod / JSON schema，描述节点可配置项
}
```

`graph` JSON 中每个节点实例引用一个 `type`，配置值对着 `configSchema` 校验。

---

## 4. 数据模型

所有新表遵循现有 schema 约定：CUID 主键、`@@map` snake_case 表名、`createdAt/updatedAt`、
软删除用 `deletedAt`、每个字段中文 `///` 注释、显式 `@@index`。

### 4.1 实体关系

```
Project (已存在)
 ├─ Inspiration ─────────────┐
 ├─ WorkflowDefinition        │  一张卡 → 多次执行（多风格解耦）
 │    └─ graph: Json          │
 └─ WorkflowRun ◄─────────────┘
      ├─ inspirationId?  (吃哪张卡，可空)
      ├─ inputParams     (硬输入参数)
      ├─ graphSnapshot   (执行时锁定的图快照)
      ├─ RunStep[]       (每节点执行状态 + 中间产物)
      └─ (手动提升) ──► Asset
 └─ Asset (资产库：上传素材 + 提升的产物)
```

### 4.2 Inspiration（灵感卡 / 可复用输入包）

内容的最小单元，也是喂给一次运行的输入。**不再是 Agent 的产物，而是输入单元，可选**：
一次性内容可直接用 `WorkflowRun.inputParams` 内联，不必建卡；连续内容用 Inspiration
并靠 `hookIn/hookOut` 串成系列。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String @id cuid | |
| projectId | String | → Project |
| episodeNumber | Int? | 集号，可空（弱连续内容为 null） |
| orderIndex | Int? | 同项目内排序 |
| title | String | 标题/主题句 |
| theme | String? | 主题（如「曹操赤壁决策」） |
| angle | String? | 切入角度（如「从谋士视角」） |
| characters | Json? | 涉及角色列表 |
| hookIn | String? | 承接上集的呼应 |
| hookOut | String? | 留给下集的钩子 |
| notes | String? | 额外说明 |
| status | String | draft \| ready \| archived |
| source | String | agent_chat \| user_manual \| batch_plan |
| chatMessageId | String? | 软引用产出它的消息（chat 表见独立 spec） |
| createdById | String | → User |
| createdAt / updatedAt / deletedAt | | |

索引：`@@index([projectId, episodeNumber])`、`@@index([projectId, status])`。
`episodeNumber/hookIn/hookOut` 全可空，是「强/弱连续是数据属性」的落点。

### 4.3 WorkflowDefinition（工作流定义）

一张可复用的图。聊天会话与画布都绑定并 mutate 它。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String @id cuid | |
| projectId | String | → Project |
| name | String | 如「漫剧风格」 |
| description | String? | |
| status | String | draft \| active \| archived |
| version | Int @default(1) | 编辑递增，便于回溯 |
| graph | Json | 节点 + 连线（ReactFlow/ComfyUI 风格序列化） |
| createdById | String | → User |
| createdAt / updatedAt / deletedAt | | |

索引：`@@index([projectId, status])`。

**决策：图存 JSON，不拆 Node/Edge 表。** 画布天然序列化成 JSON，整图原子保存、易做版本；
端口类型校验在应用层对着节点目录注册表做，不靠数据库外键。

### 4.4 WorkflowRun（执行）

一次「灵感卡 × 工作流」的生产。由用户手动触发。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String @id cuid | |
| workflowDefinitionId | String | → WorkflowDefinition |
| inspirationId | String? | 绑定的灵感卡，可空（支持纯参数触发） |
| projectId | String | 冗余，便于按项目查 |
| status | String | queued \| running \| paused \| succeeded \| failed \| canceled |
| inputParams | Json | 硬输入参数；可内联字面值，也可**引用资产库 Asset id**（跨集物料连续性） |
| graphSnapshot | Json | 执行时锁定的图快照（之后改定义不影响历史） |
| progress | Int @default(0) | 进度（步数或百分比） |
| error | String? | 失败原因 |
| startedAt | DateTime? | |
| finishedAt | DateTime? | |
| createdById | String | **永远是 user**；运行是用户动作，非 Agent 能力 |
| createdAt / updatedAt | | |

索引：`@@index([workflowDefinitionId])`、`@@index([projectId, status])`、`@@index([inspirationId])`。

**决策：Run 快照图。** 执行时把定义快照进 `graphSnapshot`，定义后续变更不影响历史运行。

### 4.5 RunStep（节点执行状态 + 中间产物）

每个节点一行，是「断点续跑、单节点重跑、过程可观测」的物理基础，也承载中间产物。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String @id cuid | |
| runId | String | → WorkflowRun |
| nodeId | String | 对应 graphSnapshot 中的节点 id |
| nodeType | String | 冗余，节点类型 |
| status | String | pending \| running \| succeeded \| failed \| skipped |
| input | Json? | 该节点的入参（来自上游输出） |
| output | Json? | 中间产物（含 storageKey / 文本 / 引用），运行作用域、自动可见 |
| error | String? | |
| startedAt | DateTime? | |
| finishedAt | DateTime? | |
| createdAt / updatedAt | | |

约束：`@@unique([runId, nodeId])`、`@@index([runId])`。
**中间产物默认只活在这里，不进资产库**，除非用户手动提升（见 4.6）。

### 4.6 Asset（资产库）

资产库只装两种东西：**用户上传的素材** + **被手动提升的产物**。可被任意工作流消费
（如 Asset 输入节点引用库中素材）。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String @id cuid | |
| projectId | String | → Project（冗余，便于按项目查） |
| kind | String | script \| image \| audio \| video |
| source | String | upload（用户上传）\| promoted（从运行提升） |
| inspirationId | String? | 关联灵感卡，便于按集查产物 |
| promotedFromRunId | String? | 提升来源运行（source=promoted 时） |
| promotedFromNodeId | String? | 提升来源节点（source=promoted 时） |
| storageKey | String | OSS 对象 key |
| url | String? | 公共或签名 URL |
| mimeType | String? | |
| sizeBytes | Int? | |
| meta | Json? | 时长/分辨率等 |
| createdById | String | → User |
| createdAt / updatedAt / deletedAt | | |

索引：`@@index([projectId, kind])`、`@@index([inspirationId])`。

---

## 5. 关键决策汇总

| # | 决策 | 取舍 |
|---|---|---|
| D1 | 节点目录放代码注册表，不入库 | 版本可控、加节点免迁移；DB 只存实例 |
| D2 | 图存 `graph` JSON，不拆 Node/Edge 表 | 贴合画布序列化、整图原子保存；类型校验在应用层 |
| D3 | Run 快照图 + RunStep 逐节点状态 | 历史不受定义变更影响；支持续跑/重跑/可观测 |
| D4 | 产物分两层：RunStep.output（运行内）vs Asset（库，手动提升） | 中间产物默认不污染库；提升后才跨工作流复用 |
| D5 | 运行仅用户手动触发 | Agent 只搭不跑，权限边界清晰 |
| D6 | Inspiration 降级为「可选输入包」 | 一次性内容内联参数即可；连续内容用卡 + 钩子 |
| D7 | 跨集/跨工作流信息只走输入（Inspiration + Asset 引用），节点保持纯净 | 保住确定性流水线；逃生口节点是唯一显式例外 |
| D8 | 一个工作流 = 一集配方，跑 N 次；系列用 `episodeNumber` 表达，不建 Series 表 | 配方可复用；MVP 不过度建模 |

---

## 6. 边界（本次不做）

- **聊天持久化（Conversation / Message）单独成一份 spec。** 它涉及消息流、工具调用日志、
  流式输出，是另一类问题。本设计中 `chatMessageId` 仅作可空软引用，不阻塞。
- **聊天↔画布的实时双向同步机制**（WebSocket/轮询、冲突处理）属实现层，在实现计划中细化，
  本数据模型只确立「graph 是单一事实源」这一原则。
- **工作流执行引擎本身**（节点调度、adapter 层、重试）是 P1 制作层的独立工作，本设计只提供
  其落库所需的数据结构（Run / RunStep）。
- **节点目录的完整节点清单与各自 configSchema** 在实现时补全，本设计只确立三类结构与端口类型。

---

## 7. 迁移与落地顺序

1. 新增 5 张表（Inspiration / WorkflowDefinition / WorkflowRun / RunStep / Asset）到
   `prisma/schema.prisma`，并在相关已存在模型（Project / User）上补反向关系。
2. `npx prisma migrate dev` 生成迁移；遵循 CLAUDE.md「schema 变更必加迁移」。
3. 建立 `lib/workflow/node-catalog.ts` 节点目录注册表与端口类型定义。
4. 后续在此基座上接入 API 与前端数据层（替换对应 mock）。
