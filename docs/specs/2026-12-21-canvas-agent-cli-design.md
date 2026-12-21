# 创意画布 Agent · CLI、Skills 与多端编辑

2026-12-21 · 方案已对齐，待开发。首期交付 OpenTV CLI 和 opentv-canvas Skill，随后接入内置 Pi Agent 和 MCP。

## 系列设计

| 文档 | 开发范围 |
| --- | --- |
| [画布 Agent 重构](2026-12-21-canvas-agent-runtime-design.md) | Pi 运行时、上下文、节点函数、计划审批、用户插话与交互 |
| [并发处理与冲突恢复](2026-12-21-canvas-concurrency-design.md) | 写入队列、版本检查、冲突决策、草稿重放、分镜一致性 |
| 本文 | CLI、Skills、外部授权与 MCP 接入 |

创作者把剧本和角色参考图放在本地目录，让 Codex 或 Claude Code 读取素材，在指定项目中搭好五个镜头，填写图片和视频提示词并排版。网页关闭时也能完成编排。网页打开时，创作者能看到新增节点，继续编辑自己的内容，最后亲自启动生成。

## 1. 能力边界与调用路径

只面向创意画布，一个项目一张图。生产工作流、集文档和剪辑时间线保持独立。首期先用命令行验证真实读写、并发和错误恢复，再用 Skill 验证外部 Agent 能否完成创作任务。MCP 复用已经验证的工具协议。

```text
外部 Agent + Skill / 开发者 → CLI ─────┐
外部 MCP Client → 本地 stdio Server ──┴→ API Client → HTTPS 项目接口 ─┐
内置 Pi Agent → Pi 工具适配器 ────────────────────────────────────────┤
                                                                     ↓
                                                    工具注册表 → 命令调度
                                                                     ↓
                                            Canvas SDK → Canvas / Storyboard
                                                                     ↓
                                             PostgreSQL 提交 → Redis → SSE
```

- 工具注册表统一维护名称、说明、输入与输出、权限、执行函数。内部直接调用，外部通过 API 调用。内置 Agent 不重复挂载自己的 MCP，第三方工具按来源区分名称。
- Canvas SDK 用纯 TypeScript 表达节点默认值、端口、字段、引用和布局规则。浏览器和服务端共用，独立于 React、Zustand 和 Prisma。
- 手动编辑保留本地即时反馈和增量 PATCH，提交时共用版本检查、合并规则和变化通知。视口、选区、焦点归浏览器实例。外部默认只操作持久化数据。
- 每个 Agent 维护独立会话、计划和读取依据。项目共享文档与提交规则。外部操作不需要打开网页或启动内置模型。

### 代码落点

| 位置 | 职责 |
| --- | --- |
| `lib/canvas/core`、`lib/canvas/nodes` | 从现有 registry、agent-contract 和画布组件抽出查询、节点定义、业务函数与命令 |
| `lib/canvas/tools`、`lib/canvas/server` | 注册工具、鉴权、调度、持久化、回执与变化通知 |
| `components/canvas/store` | 扩展现有保存机制，接收远程变化、重放本地编辑 |
| `app/api/v1/projects/[projectId]/canvas` | 对外查询、命令、版本及事件接口 |
| `packages/contracts`、`packages/client`、`packages/cli` | 共享 Zod 契约、HTTP 客户端、命令行及后续 MCP 适配器 |
| `skills/opentv-canvas` | SKILL.md、按需阅读的规则和可直接运行的示例 |
| `lib/agent/runtime`、`components/canvas/agent` | 后续内置运行时和交互面板 |

沿用 npm 与根 package-lock.json。对外包暂定 `@opentv/cli`，命令名 `opentv`。客户端包只带公共契约和调用逻辑。

## 2. CLI 与项目授权

以下命令为目标接口。首期先支持已有项目。创作者在网页签发限定项目和权限的访问令牌，CLI 登录时交互读取并保存到用户凭证存储。自动化可通过 OPENTV_TOKEN 注入，OPENTV_BASE_URL 指定站点。命令行参数、仓库配置和日志不存密钥。

```bash
opentv login
opentv whoami
opentv projects list --json
opentv use project_001
opentv canvas describe --json
opentv nodes list --type image --json
opentv nodes get image_01 --json
opentv nodes tools image_01 --json
opentv nodes call image_01 getConfig --json
opentv assets import ./character.png --json
opentv canvas apply --file operations.json --dry-run --json
opentv canvas apply --file operations.json --json
opentv canvas validate --json
```

- 项目优先级为显式 `--project`、进程级 `OPENTV_PROJECT_ID`、工作目录 `.opentv/project.json`。文件只存站点与项目 ID。写入无目标时拒绝执行，不猜最近项目。切换目录不会影响其他会话。
- 首期权限分为读取、编辑、删除、素材读取、素材上传、组织技巧读取。服务端从凭证解析用户，复用 `lib/projects/access.ts` 的项目成员校验，限制项目类型和授权范围。撤销授权或退出组织后下次调用即失效。来源由入口确定。
- 只有本地 CLI 或本地 MCP 读取用户指定文件，通过现有上传链路获得素材 ID。服务端不接受客户端本机路径作为素材引用。平台模型密钥留在服务端。
- 常用操作提供 `nodes create/move/delete`、`connect`、`edges list`、`canvas layout` 等快捷命令，统一编译成业务命令。全量能力通过 `tools list/describe/call` 发现和执行。
- 支持 `--file -` 从标准输入读取 JSON。`--json` 下标准输出只写结果，诊断写标准错误。退出码 0 成功、1 业务失败、2 参数错误、3 授权失败、4 资源不存在、5 冲突、6 网络或服务不可用。

## 3. 工具与节点契约

| 工具 | 行为 |
| --- | --- |
| project_list / project_get | 列出可访问项目，返回实际目标、项目名称与网页链接 |
| canvas_describe / canvas_search | 摘要、版本、按类型或标题分页查找，返回稳定 ID |
| canvas_get_nodes / canvas_get_edges / canvas_get_types | 按需取字段、上下游、端口、创建规则。长文本明确返回截断位置和下一段游标 |
| canvas_apply / canvas_layout / canvas_validate | 批量编辑、指定范围排版、检查连线、参数、素材引用 |
| node_get_tools / node_call | 按节点实例发现实际函数、参数和权限，再调用 |
| asset_list / asset_get / asset_import / asset_attach | 查询、上传、将已有素材放入画布 |
| skill_list / skill_read / model_list | 按权限读取组织技巧，查询当前模型能力 |

独立媒体节点的提示词写入 Canvas.graph。绑定资产或镜头的提示词分别走 Storyboard 的 assetId、shotId。组壳只读。节点按绑定、预设和模型返回 getConfig、setConfig、getPrompt、setPrompt、listShots 等可用函数。模型范围取自 `lib/ai/model-registry.ts`，引用统一用 `@资产名`。修改前读取全文，保留真实引用，避免用截断摘要替换正文。

首个可用版本先开放独立节点读写和绑定节点读取。分镜写入在所有相关写者具备版本保护后开放。保留原有多选引用和按需附图。新建项目、截图、浏览器定位和删除能力逐项开放。外部工具不提供整图 PUT 或自动启动计费生成。

### 批量命令

下例表示首次创建空画布时的 operations.json。已有画布须使用查询返回的真实 baseVersion。命令 ID 由调用端生成，网络重试沿用同一个 ID。

```json
{
  "commandId": "cmd_demo_001",
  "baseVersion": null,
  "operations": [
    {"op":"create_node","ref":"cover","type":"image","fields":{"title":"咖啡馆","prompt":"晨光照在木桌上"}},
    {"op":"create_node","ref":"clip","type":"video","fields":{"title":"第一镜","duration":5,"prompt":"镜头缓慢推近咖啡杯"}},
    {"op":"connect","source":"$cover","target":"$clip"},
    {"op":"layout","nodes":["$cover","$clip"],"direction":"LR"}
  ]
}
```

批次内用 `$ref` 引用新节点。先在内存中按顺序验证整批命令，再一次提交 Canvas.graph。首期不混合提交 Storyboard、素材上传和生成任务。成功返回 commandId、新版本、临时引用到真实 ID 的映射、变更摘要及画布链接。失败返回 code、operationIndex、目标和可执行的恢复建议。`--dry-run` 复用同一套计算与校验，不落库、不占用命令 ID，正式提交仍检查版本。

## 4. 并发与恢复

沿用[增量保存设计](2026-12-14-canvas-persistence-design.md)。现有 PATCH 用 updatedAt 做条件更新，lastBatchId 只能识别最近一批。当前 upsert 会替换完整节点，409 后直接换版本重发可能覆盖其他字段。

### 写入顺序与幂等

1. 同一项目的 Agent、CLI、MCP 和后台结果写回共享短写队列，不同项目独立执行。查询、推理、上传和媒体生成在队列外运行。失败不阻塞后续命令，取消时等待已开始的提交收尾。
2. 进程内队列负责排序，跨进程与手动 PATCH 由 PostgreSQL 版本条件更新兜底。新图仅在确实无记录时允许 null 基线。
3. 增加 CanvasCommandReceipt，项目 ID 与命令 ID 联合唯一。回执与修改在同一事务内提交，只保存版本、创建 ID 和结果摘要。重复请求返回原结果。配套 Prisma 迁移，按重试窗口保留回执。
4. 只有能确认修改互不影响的增量命令才可重放，总尝试次数最多三次。内容冲突立即返回，重新决策后的新命令使用新 ID。
5. 提交成功后通过 Redis Pub/Sub 发布版本、来源、命令 ID 和受影响节点，SSE 通知页面。重连和重新聚焦时查版本补漏，数据库是恢复依据。

### 读取前提与三方合并

Base 为读取时的共同基线，Local 为本次希望保留的修改，Remote 为服务端最新状态。Local 未变则采用 Remote，Remote 未变则采用 Local，双方结果一致直接接受。按稳定 ID 和业务字段组合并，删除与编辑相遇、同字段不同值时明确返回冲突。

内置 Agent 保存本轮读取依据，独立 CLI 进程通过命令文件携带 baseVersion 和目标字段的 expected 原值。缺少旧值且版本过期时要求重读。即使提交时拿到了最新版本，也要核对创作时依据的提示词、素材引用等是否已变化。

| 场景 | 决策 |
| --- | --- |
| 用户拖动节点，Agent 改提示词 | 位置与正文分别保留 |
| 双方改模型和分辨率 | 合并后按模型重新检查合法组合 |
| 用户编辑期间 Agent 自动排版 | 跳过人工移动的节点，报告跳过项 |
| 用户与 Agent 同改正文 | 保留用户编辑和远端版本，Agent 获取最新内容后重新决策。创作意图不兼容时由用户选择 |
| 两个 Agent 同改正文 | 先提交者生效，后提交者收到 STALE_CONTENT，重读后再决定 |
| 删除节点与新增连线同时发生 | 拒绝失效连线，禁止重放时复活已删除节点 |

网页未提交的输入只有浏览器知道。远端更新到达时保留本地编辑和冲突版本，避免强制刷新或覆盖正在输入的富文本。若 Agent 已经提前提交，不能假设服务端能预知用户草稿，由页面提供保留本地或采用远端的选择。

### 本地草稿与分镜

浏览器保留已确认基线、inFlight 和 pending。收到外部版本时先核实在途批次是否已提交，再把未确认变更重放到最新基线上。同步更新 Zustand 与 IndexedDB。应用远端状态时不触发二次保存，保留视口和选区。无冲突编辑继续同步。

Storyboard 独立维护版本。当前 patchShot、patchAsset 读数组后整列写回，浏览器串行队列无法覆盖跨端写入。工作台、Agent、生成回写都要按记录版本和稳定 ID 更新，目标不存在时显式失败。生成期间输入改变，旧结果保留为候选。任务受理与恢复沿用[生成任务方案](2026-12-21-canvas-task-reliability.md)。

## 5. Skill、内置 Agent 与 MCP

**opentv-canvas Skill** 教外部 Agent 先确认目标项目，读取摘要，按需搜索和分页取全文，发现节点函数，导入素材，规划布局，预览并提交批量操作，回读 ID 和引用，最后返回项目链接。冲突时重读受影响字段，保留用户修改。仅在意图不可兼容时询问用户。references 收录节点、布局、素材和冲突规则，examples 提供可执行的分镜与广告画布样例。动态参数以 CLI 查询为准。

**内置 Agent** 采用 pi-agent-core 管理循环、事件、steer 插话、followUp 追加和取消，pi-ai 对接现有网关。会话继续持久化在 PostgreSQL。Chat 只读，Plan 可探索、提问和提交计划，批准后 Agent 才按授权执行。保留只允许修改本轮引用节点的选择，写权限在执行层检查。工具卡片区分本地已应用与服务端已保存。

**验证边界** 本地 pi-ai 1.10.0 通过现有平台密钥调用 Evolink 豆包 Seed 2.1 Lite，关闭思考后完成真实流式工具往返，模拟 get_canvas 返回 17，模型正确回传，两个请求均有 usage。切换内置运行时前仍需验证 DeepSeek 推理历史、Gemini、视觉输入、搜索、历史消息和站内积分结算。AI 路由继续通过 withProjectAi，保留现有计费入口。

**MCP** 首先由同一 npm 包提供 `opentv mcp --project project_001`，各 stdio 实例独立绑定目标。MCP 将相同结构化结果与业务冲突返回给模型。后续按云端客户端需要增加 Streamable HTTP 与远程授权。浏览器选择与定位须显式绑定页面会话。

## 6. 交付顺序与验收

- [ ] **命令与同步**。同节点移动与改词均保留，同字段冲突可恢复，断线后重放不重复创建。在途确认、未发送草稿和外部更新交错时不丢操作。两个分镜并发写入互不覆盖。
- [ ] **CLI**。无浏览器完成授权、查询、素材导入、节点编辑、批量连线与布局。跨项目误写被拒绝，预览无副作用，非法操作整批回滚，多进程并发测试覆盖冲突退出码。
- [ ] **Skills**。用 Codex 或 Claude Code 从本地剧本和参考图搭建五镜头画布，回读节点与引用，网页可见且不触发媒体生成。区分模拟测试与真实客户端验收。
- [ ] **内置 Pi Agent**。完成模型与计费验证，验证模式权限、计划批准、插话、取消、结果展示和会话恢复。
- [ ] **MCP**。用真实客户端发现工具、调用节点函数，验证 CLI、MCP、内置 Agent 同项目并发时共用冲突规则和回执。

## 7. 设计参考

- [OpenPencil](https://openpencil.dev/development/architecture) 共享工具定义和适配器，[MCP Excalidraw](https://github.com/yctimlin/mcp_excalidraw) 的 CLI、标准输入与 Skill。
- [Toonflow 节点函数](https://github.com/HBAI-Ltd/Toonflow-app/blob/HEAD/packages/tools/canvas/src/runtime.ts)与[画布执行队列](https://github.com/HBAI-Ltd/Toonflow-app/blob/HEAD/apps/web/src/pages/workspace/panels/canvas/useCanvasTools.ts)。
- [BeatDesign 三方合并](https://github.com/BeatAPI/BeatDesign/blob/main/src/components/beatcanvas/use-project-snapshot-lifecycle.ts)与[tldraw 本地变更重放](https://github.com/tldraw/tldraw/blob/main/packages/sync-core/src/lib/TLSyncClient.ts)。
