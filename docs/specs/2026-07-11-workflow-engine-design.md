# Inspira · 工作流执行引擎(MVP)设计

> 状态:已批准
> 日期:2026-07-11
> 范围:进程内 DAG 执行引擎 + 桩执行器 + SSE 进度流 + 画布运行观测。
> 关联:[2026-07-11-workflow-canvas-design.md](./2026-07-11-workflow-canvas-design.md)(画布已真实化)、
> [2026-06-29-content-engine-design.md](./2026-06-29-content-engine-design.md)(Run/RunStep 数据模型)。

---

## 1. 已确认的决策

| # | 决策 |
|---|---|
| D1 | **不用 LangGraph**。管线是用户画的确定性 DAG(端口数据流、逐节点落库),自写 ~200 行调度器;LangGraph 留给后续 Agent 节点内部与策划层对话 Agent |
| D2 | **桩执行器先行**:每个节点类型一个假实现(睡 1-3s 吐占位产物),引擎与观测这轮做真,AI 供应商下一轮经 adapter 换入 |
| D3 | **进程内执行,按可搬进 worker 的方式写**:执行器为纯模块、不依赖请求上下文,DB 是唯一事实源;队列/worker 是后续升级 |
| D4 | **SSE 推进度**:连接先发全量快照再发增量,断线重连必发快照兜底,不存在丢事件问题 |

## 2. 引擎本体 `lib/workflow/engine/`

```
executeRun(runId, db, opts?)
  ├─ 读 run + graphSnapshot → 校验图 → 建依赖表
  ├─ 跳过已 succeeded 的 step(断点续跑天然免费,靠 @@unique([runId,nodeId]))
  ├─ 循环:找就绪节点(所有入边的上游已 succeeded)
  │    ├─ 本波次并行执行(Promise.allSettled)
  │    ├─ 每节点:RunStep running → 写 input → 桩执行 → 写 output → succeeded/failed
  │    ├─ 每次落库后 emit 进程内事件(按 runId 注册的 EventEmitter)
  │    └─ 波次间检查取消标记(DB status=canceled)
  ├─ 无就绪节点但仍有未完成 → 图有环/死锁 → run failed
  ├─ 任一节点失败 → 未执行的下游全部 skipped → run failed
  └─ 全部完成 → run succeeded;progress = 完成数/总数
```

- **输入装配**:节点 inputs = 按入边把上游 step 的 `output[sourcePort]` 挂到 `targetPort`(扇入=1 保证无歧义)
- **db 注入**(仓库既有模式):测试用内存假库,生产传 prisma
- **opts**:`{ executors?, stepDelayMs? }`——测试关延时、换执行器

### 桩执行器 `executors.ts`

注册表 `nodeType → async ({inputs, config, inputParams}) → outputs`(按端口名 keyed):

| 节点 | 桩行为 |
|---|---|
| inspiration_input | 从 `inputParams.topic` 编造结构化 spec |
| script | 吐包含主题的假文案(text) |
| generate_image | 吐占位图路径 + 尺寸(image) |
| generate_video | 吐占位视频引用 + 封面(video + cover) |
| tts / filter / compose | 各吐对应类型占位产物 |
| interface | **没配 url 就真的抛错**——故意留的失败→重跑演示口 |
| agent | 回显 prompt 与输入 |
| publish | 空产物,标记"已发布(演示)" |

## 3. 事件 `events.ts`

进程内订阅注册表:`subscribe(runId, listener)` / `emit(runId, event)` / 自动清理。
事件类型:`run`(状态+进度)、`step`(nodeId+状态+产物)。SSE 层只是把它接到响应流。

## 4. API

```
POST /api/projects/[projectId]/workflow/run   校验成员 → 默认工作流 → 已有进行中 run 则 409
                                              → 创建 run(快照图+inputParams)→ 异步 executeRun → 201 {runId}
GET  /api/runs/[runId]/events                 SSE:先全量快照(run+steps),后增量,15s 心跳,终态后关闭
POST /api/runs/[runId]/cancel                 queued/running → canceled(波次间生效)
POST /api/runs/[runId]/resume                 failed/canceled → 失败与跳过的 step 重置 pending → 重新 executeRun
```

runId 级接口都做 run→project→组织成员 访问校验。

## 5. 画布运行体验

- 工具栏「**运行**」按钮 → 弹窗填「主题」(inputParams)→ 开跑
- 节点状态实时渲染:运行中(朱砂脉冲)/ 成功(绿勾)/ 失败(红叉)/ 跳过(变暗);右上角进度 `3/7`
- 配置抽屉底部新增「**运行结果**」区:该节点 step 的输入/输出(JSON,图片类产物带预览)
- 运行中**锁定编辑**(不可拖/连/删/加,防止图与快照漂移);失败出「重试」,进行中出「取消」
- 页面加载时带出最新 run,刷新后进行中的 run 继续观测
- 前端 `use-run-events` hook 管 EventSource 生命周期(快照+增量合并成 steps 状态表)

## 6. 边界(本次不做)

真 AI adapter、运行历史列表(只看最新 run)、产物提升资产库、同工作流并发多 run、队列/worker、Agent 节点真实智能。

## 7. 测试与验收

- 引擎单测(内存假库):线性推进顺序、扇出并行、失败级联 skipped、断点续跑跳过已成功、取消中止、环检测
- 桩执行器:各节点输出形状
- 全量门禁 + 手动 smoke:运行种子图看节点依次亮起 → Interface 节点不配 url 跑失败 → 重试 → 取消
