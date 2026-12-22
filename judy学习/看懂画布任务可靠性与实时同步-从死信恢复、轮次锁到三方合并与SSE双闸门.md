# 看懂画布任务可靠性与实时同步：从死信恢复、轮次锁到三方合并与 SSE 双闸门

> 本文把一次深度问答拆解完整沉淀下来：前半部分讲 **生成任务（`CanvasTask`）怎么做到关页不断批、转存失败不重跑、死信能人工救回、旧 Worker 和旧成品都不乱覆盖**；后半部分讲 **画布增量更新为了适配并发冲突做了哪些改造、Redis Pub/Sub + SSE 怎么主动推送通知、以及双闸门和 9 个 `saveStatus` 状态如何配合**。

所有代码路径均对应 OpenTV 仓库真实实现，适合结合代码逐段对照阅读。

---

## 一、生成任务可靠性：解决哪 4 个痛点？

改造前，前端直接发起生图/生视频请求并等结果返回，很容易踩四个坑：

1. **关页 / 刷新就断批**：一次生成 12 镜，中途关掉标签页或网络抖一下，整批任务中断、进度丢失。
2. **双击 / 超时重试重复下单**：请求超时用户再点一次，供应商收到两笔订单、扣两次钱。
3. **转存失败要重跑**：AI 已经生成好图片/视频并返回了临时 URL，但上传到自己 OSS 时网络抖动失败——如果只能重头重试，又要重新调 AI 花一次钱。
4. **旧结果晚到覆盖新图**：用户刚改完提示词或换了一张图，上一轮慢吞吞跑完的任务回写时直接把新图覆盖掉了。

核心方案是引入持久化 [CanvasTask](../prisma/schema.prisma) 表（带唯一索引 `@@unique([projectId, userId, requestId])`）+ 共享 BullMQ Worker：

- **防双击与关页续跑**：`POST /api/projects/[projectId]/canvas/tasks` 先调用 `acceptTask()` / `acceptStory()` 落库，再异步投递 BullMQ 队列，立刻返回 **`202 Accepted` + `taskId`**（[tasks/route.ts](../app/api/projects/[projectId]/canvas/tasks/route.ts)）。同一 `requestId` 并发进来会被数据库唯一索引（`P2002`）拦住。
- **防 Redis 临时故障**：数据库提交即受理成功；即便此刻 Redis 挂了，后台 `recoverCanvasTasks()` 也会把停在 `queued` 的任务补投回队列（[store.ts](../lib/canvas/tasks/store.ts)）。
- **整组 12 镜原子受理**：`acceptStory()` 在同一个 Prisma 事务里创建 1 个 `batch` 父行 + N 个子任务，子任务各自并发执行，单镜失败互不阻塞（[story.ts](../lib/canvas/tasks/story.ts)）。

---

## 二、先搞懂一个词：「下单」到底是啥意思？

在代码语境里，**「下单」就是我们后端向第三方 AI 平台（比如 Evolink 等图片/视频生成服务）发一条 HTTP 请求，让它真正开始生成并扣费。**

用点外卖类比整个任务生命周期，一眼就通：

| 阶段 (`stage`) | 外卖类比 | 系统做了什么 | 关键落库字段 |
| --- | --- | --- | --- |
| `accepted` | 把想吃的记在备忘录里 | 任务已入库入队，**还没发请求给 AI，不花钱** | `status: "queued"` |
| `submitting` | 按下「提交订单/付款」，请求正在飞 | 参数与凭证过检后进入**风险区间** | `stage: "submitting"` |
| `polling` | 美团返回订单号了 | 立刻记下订单号；之后断线重启**只查原单，绝不重下单** | `providerTaskId` |
| `uploading` | 外卖送到门口，往自家冰箱搬 | 先存供应商临时链接，再下载转存到自家 OSS | `result.tempUrl` |
| `stored` | 已经放进自家冰箱 | 覆盖为永久 OSS 地址，等待安全回写画布/分镜 | `result.url` |
| `done` | 上桌开吃（或放进备用盘） | 对比 `input.before`：未变则 `completed`，已变则 `candidate` | `status: "completed" \| "candidate"` |

> **为什么 `submitting` 叫风险区间？** 如果请求飞出去的瞬间断网了、没收到返回值（`providerTaskId` 仍是 `null`），对面到底接没接单、扣没扣钱谁也不知道。这时候**绝不能自动再发一次请求**，否则可能点两份、扣两份钱。

---

## 三、按阶段持久化状态机与数据流

核心实现：[lib/canvas/tasks/worker.ts](../lib/canvas/tasks/worker.ts)

```text
accepted   (已受理入队，未调供应商)
   ↓ beforeSubmit 回调（参数/凭证检查通过后才进入）
submitting (正在向供应商下单 —— 若此刻崩溃且无单号 → uncertain)
   ↓ record 回调（拿到供应商订单号，立刻写入 providerTaskId）
polling    (已有单号；断线/重启后只查原单，绝不重新下单)
   │  └─ 失败且 attempt <= 3 → retrying (5s / 15s / 45s) → 耗尽 → dead_letter
   ↓ recordTemp 回调（拿到供应商临时结果地址，存入 result.tempUrl）
uploading  (正在转存到自有 OSS —— 若失败只补转存，不重跑 AI)
   │  └─ 失败且 attempt <= 3 → retrying (5s / 15s / 45s) → 耗尽 → dead_letter
   │  └─ 人工点击 resume → 直接从 result.tempUrl 补转存！
   ↓ 转存成功（永久 URL 存入 result.url）
stored     (已持久化到 OSS，等待安全回写画布/分镜)
   ↓ adopt() / adoptStory()
done       (输入未变 → completed 覆盖应用；输入已变 → candidate 留作候选)
```

### 4 个典型场景的数据演进

1. **正常全流程**：`accepted` → `submitting` → `polling`（写 `providerTaskId: "evo_9821"`）→ `uploading`（写 `result.tempUrl`）→ `stored`（写 `result.url`）→ `done`（`status: "completed"`）。
2. **下单瞬间崩溃**：`submitting` 且 `providerTaskId = null`，心跳停摆 > 90s → `recoverCanvasTasks()` 标为 `uncertain`（`errorCode: "SUBMISSION_UNKNOWN"`），**禁止自动重下单**；用户核对账单后点「已核对订单，解除占用」→ `controlTask("release")` 标为 `cancelled` 且 `attempt + 1`。
3. **OSS 转存失败 + 死信恢复**：AI 已出图并存好 `result.tempUrl`，OSS 上传报错 → 进入 `retrying`（5s / 15s / 45s 退避）→ 第 4 次仍失败进入 `dead_letter` → OSS 恢复后用户点「继续保存素材」→ `controlTask("resume")` 设回 `queued` 且 `attempt + 1` → Worker 发现 `result.tempUrl` 还在，**直接调用 `persistToOss()` / `persistVideo()` 只补转存，零 AI 费用**（验证测试见 [worker.integration.test.ts](../lib/canvas/tasks/worker.integration.test.ts)）。
4. **旧 Worker + 迟到成品**：
   - 卡住的旧 Worker 拿 `attempt = 1` 回写时被 `WHERE id = ? AND attempt = 1 AND status = "running"` 拦住（影响 `0` 行）；
   - 即便轮次合法，若用户期间改了节点提示词/模型/参考图，`adopt()` 对比 `input.before` 发现不一致，把结果存为 `candidate`，绝不覆盖新稿。

---

## 四、「死信恢复」到底是啥？

通俗类比快递派送：
- 第 1 次没送到，等 **5 秒** 再送；
- 第 2 次没送到，等 **15 秒** 再送；
- 第 3 次没送到，等 **45 秒** 再送；
- **连续重试都失败后**，系统不再死循环消耗资源，而是把这单放进「**死信（`dead_letter`）**」隔离区，保留现场等待人工决定怎么处理。

在 [worker.ts](../lib/canvas/tasks/worker.ts) 里，`BACKOFF_MS = [5000, 15000, 45000]`：
- 首跑 `attempt = 1` 失败 → 等 5s 后 `attempt = 2`
- `attempt = 2` 失败 → 等 15s 后 `attempt = 3`
- `attempt = 3` 失败 → 等 45s 后 `attempt = 4`
- `attempt = 4` 仍失败（`attempt <= 3` 为 `false`）→ 进入 **`dead_letter`**。

三种暂停/终态的区别：

| 状态 | 含义 | 有无 `providerTaskId` | 系统行为 | 前端按钮（[media-node.tsx](../components/canvas/nodes/media-node.tsx)） |
| --- | --- | --- | --- | --- |
| `failed` | 参数/凭证检查没过，或供应商明确报错 | 可能有 / 无 | 直接结束，不再重试 | — |
| `uncertain` | 在 `submitting` 阶段崩溃/超时，不知对面是否接单 | **无** | 禁止自动重投，防重复扣费 | 「已核对订单，解除占用」（`release`） |
| `dead_letter` | **已有供应商订单**（轮询或转存失败），重试耗尽 | **有** | 停止自动重试，保留 `providerTaskId` 和 `result.tempUrl` | 「继续保存素材」/「继续查询原订单」（`resume`） |

### `recoverCanvasTasks()` 的回收顺序示例

[lib/workflow/tasks/worker.ts](../lib/workflow/tasks/worker.ts) 每 **15 秒** 定时执行一次 `recoverCanvasTasks()`。假设此时库里有 4 条异常任务：

| 任务 | 当前状态 | `heartbeatAt` | `providerTaskId` | `attempt` / `nextRetryAt` | 扫描后变成 | 原因 |
| --- | --- | --- | --- | --- | --- | --- |
| A（刚下单就宕机） | `running` / `submitting` | 120s 前 | `null` | `1` / `null` | **`uncertain`** | 不知道对面扣没扣钱，禁自动重下单 |
| B（查单途中重启） | `running` / `polling` | 120s 前 | `"evo_101"` | `1` / `null` | **`queued`（`attempt=2`）** | 已有单号，重新入队只查原单 |
| C（还没开跑就丢队） | `running` / `accepted` | 120s 前 | `null` | `1` / `null` | **`queued`（`attempt=2`）** | 还没进入下单区间，安全重投 |
| D（转存退避到期） | `retrying` / `uploading` | — | `"evo_202"` | `2` / 已过期 | **`queued`（`attempt=3`）** | 退避时间到，重新入队只补转存 |

最后统一把所有 `status = "queued"` 的任务调用 `enqueueCanvas()` 补投回 BullMQ。

---

## 五、深度追问：轮次锁 vs 旧结果保护，还有 BullMQ 不是 IPC 吗？

### 1. 两道互不干扰的锁

| 机制 | 拦的是谁 | 怎么判断 | 被拦住后怎么办 |
| --- | --- | --- | --- |
| **轮次锁（`attempt`）** | 过时的 **Worker 回调** | `WHERE id = ? AND attempt = ? AND status = "running"` | 更新 `0` 行，静默退出 |
| **旧结果保护（`input.before`）** | 过时的 **生成成品** | 对比受理前与当前节点/上游输入快照（忽略标题与坐标） | 存为 `candidate` 候选，等人工决定 |

### 2. 「BullMQ Worker 是进程间通信，怎么可能出现旧 Worker 抢写？」

这个问题抓得非常准！**BullMQ Worker 进程虽然从 Redis 领任务，但执行过程中绝不是纯 IPC**，真实撞车有 4 种情况：

1. **单进程、零断网也会撞车：人工点「取消 / 恢复」**
   - Worker 正在 `await generateAssetImage(...)`（`attempt = 1`，要等 30 秒）。
   - 第 10 秒用户在网页点「取消自动应用」→ `controlTask()` 把 `status` 改成 `cancelled`，同时 `attempt` 推进为 **`2`**。
   - 第 30 秒，那个还在飞的 `await` 返回了。没有 `attempt` 锁，它就会把已取消的任务又覆盖回 `completed`。
2. **心跳写的是 PostgreSQL，且失败会被 `.catch()` 吞掉**
   ```ts
   const timer = setInterval(() => {
     void tasks.updateMany({ where, data: { heartbeatAt: new Date() } }).catch(console.error)
   }, 15000)
   ```
   当 Worker 与 Postgres 之间发生闪断、主从切换或连接池打满 > 90 秒时，心跳只是打一行 `console.error`，Worker 不会中止正在 `await fetch()` 的任务；另一个副本或恢复后的 `recoverCanvasTasks()` 会判定它失联并把 `attempt` 加 1。
3. **多副本部署 / 滚动发布本来就是跨机器**
   新旧 Worker 容器同时在线期间，它们连同一个 Redis 与 PostgreSQL，全程都是 TCP 网络。
4. **Node.js 事件循环卡顿 / 容器限流**
   长 GC STW、CPU throttling 或内存 swap 都会冻结 `setInterval`，导致心跳停摆。

> **一个精确细节**：BullMQ 自己的 stalled job 重投其实已经被入口条件 `status: "queued"` 挡住了——真正会推进 `attempt` 的**只有 `controlTask()` 和 `recoverCanvasTasks()`**。所以 `attempt` 本质上是**数据库层的乐观 fencing token（栅栏令牌）**。

---

## 六、画布增量更新如何适配并发冲突？

从 git 历史看，画布增量更新在原有基础上连着做了两轮大改造（`edc4dd5`、`a93cef8`）：
- **早期（`fd77615` / `6cac170`）**：`PATCH` 只靠 `Canvas.lastBatchId` 判重（仅记住最后 1 批）+ `updatedAt` 乐观锁 + IndexedDB 串行发送。
- **改造后（`edc4dd5` / `a93cef8`）**：演进为 **统一 `submitBatch` + 命令回执表 + 短写队列 + 三方字段合并 + 模型组合校验 + 冲突裁决 UI**。

### 前后对比表

| 层次 | 改造前 | 改造后 | 代码位置 |
| --- | --- | --- | --- |
| **提交入口** | 逻辑写在 `PATCH` 路由里，只记 `lastBatchId` | 抽出统一 `submitBatch()`（浏览器/Agent/CLI/Worker 共用）+ `CanvasCommandReceipt` 回执表，**跨后续写入**也能确认旧批次 | [submit.ts](../lib/canvas/submit.ts) |
| **同项目写队列** | 并发写直撞乐观锁 | 进程内 `enqueueProjectWrite(projectId, ...)` 串行排队（同项目串行、跨项目并行）；`PUT` 整图覆盖也接进队列并支持 `baseVersion` | [submit.ts](../lib/canvas/submit.ts)、[route.ts](../app/api/projects/[projectId]/canvas/route.ts) |
| **409 响应协议** | 只返回错误文案 | 返回 `{ error, version, graph }`，把最新远端图带回给浏览器重放；查到旧回执且已有新版时附加 `latestVersion` + `graph` | [submit.ts](../lib/canvas/submit.ts) |
| **IndexedDB 草稿** | `{ baseVersion, pending, inFlight }` | 新增 **`before`**（草稿基线）与 **`flightBase`**（在途批次基线）；新增 `reconcile()` 在事务内重放 | [canvas-journal.ts](../components/canvas/store/canvas-journal.ts) |
| **三方合并 `rebase`** | 无字段级合并 | 按字段组合并；联动模型参数组（`model/duration/aspectRatio/resolution/quality`）合并后做 `validateMergedNode()` 校验；保护连线与父节点完整性 | [rebase.ts](../lib/canvas/rebase.ts) |
| **同步循环与 UI** | 撞 `409` 基本停住 | 收到 `409` 自动 `reconcile()` 最多重放 **2 次**；真冲突（`EditConflict`）进 `conflict` 并弹裁决 UI | [canvas-sync.ts](../components/canvas/store/canvas-sync.ts) |

### 端到端数据流例子：同一个视频节点 `v1`

#### 分支 A：改不同字段 → 静默自动合并

```mermaid
sequenceDiagram
    participant U as 浏览器 (Draft / IndexedDB)
    participant S as 服务端 (submitBatch)
    participant C as 同事 / CLI
    participant R as Redis + SSE

    Note over U: 1. 改 v1: prompt="夜景", pos=(300,0)<br/>before 冻住旧值 (晨光, 16:9, 100,0)
    Note over U: 2. prepare: before→flightBase<br/>打包 inFlight b1 (baseVersion: v1)
    C->>S: 3. c1 先改 v1: ratio="9:16"
    S-->>C: 200 OK (version: v2, 写 c1 回执)
    U->>S: 4. PATCH b1 (baseVersion: v1)
    S-->>U: 409 + { version: v2, graph(9:16) }
    Note over U: 5. reconcile + rebase:<br/>取你的 prompt/pos + 同事的 ratio<br/>生成新批次 b2 (baseVersion: v2)
    U->>S: 6. PATCH b2 (baseVersion: v2)
    S->>R: 事务写 v3 + b2 回执 → publishCanvas(v3)
    S-->>U: 200 OK (version: v3)
    Note over U: confirm() 清空草稿 → saved
```

而且在 `reconcile()`（[canvas-sync.ts](../components/canvas/store/canvas-sync.ts)）里，合并是**分层依次进行**的，哪怕你在 `409` 重放的那几毫秒还在打字，也一个字不丢：
1. `rebase(flightBase, inFlight, remote)` —— 在途批次 `b1` 合并到远端 `v2`；
2. `rebase(draft.before, draft.pending, next.graph)` —— 期间已落 IndexedDB 的草稿叠加进去；
3. `rebase(previous, buffer.pending, pending)` —— 内存中还没来得及落盘的最新输入再叠加进去。

如果 `b2` 提交成功但响应在回程断网了，下次重试仍带**原 `batchId: "b2"`**，服务端查回执直接返回 `200` + 原版本 `v3`（若期间别人又升到了 `v4`，还会把 `latestVersion: "v4"` 和最新图一并返回）。

#### 分支 B：同改 `prompt` → 真冲突交给人工

- `base = "晨光"`、`local = "夜景"`、`remote = "雨夜"`，三者全不相等（或者两人改出了不兼容的 `model` / `duration` 参数组合）→ 抛 **`EditConflict`**。
- 浏览器保留草稿不丢失，切到 `saveStatus = "conflict"`，弹出裁决按钮：
  - **「保留我的」→ `keepLocal()`**：先 `GET` 拿最新 `version`，再带 `baseVersion` 发 `PUT` 提交当前整图（同样进短写队列、受乐观锁保护），成功后清空 IndexedDB 草稿。
  - **「采用远端」→ `adoptRemote()`**：直接 `GET` 最新图并清空本地 `buffer.pending` 和 `journal`，无需刷新整页。

---

## 七、Pub/Sub + SSE 主动推送，为什么不会打断编辑？

### 1. 接收通知的 3 跳链路

底层是 **服务端主动推送**：**Redis Pub/Sub + SSE（Server-Sent Events）单向 HTTP 长连接**，不是轮询，也不是 WebSocket。

```text
Agent / CLI / Worker / 浏览器 PATCH
    │  (1) 事务提交成功后调用 publishCanvas()（lib/canvas/events.ts）
    ▼
Redis Pub/Sub 频道：opentv:<env>:canvas:<projectId>
    │  (2) GET /api/projects/[projectId]/canvas/events 独立 duplicate 订阅转发
    ▼
SSE 响应流 (event: canvas.changed / storyboard.changed / task.changed / check)
    │  (3) 每 20s 发 `: ping` 保活；Redis 重连补发 `check`
    ▼
浏览器原生 EventSource → requestCheck() → 空闲时才 GET /canvas
```

- **为什么用 SSE 而不是 WebSocket？** 写入本来就走 HTTP `PATCH`（需要状态码 `200`/`409`、回执、zod 校验）；推送只需服务端 → 浏览器单向，SSE 直接跑在标准 HTTP 上且浏览器原生自动重连。
- **为什么只推轻量通知不推整张图？** 避免大 JSON 挤爆 Redis 和代理缓冲；连续 10 次修改能被 `requestCheck()` 合并成 **1 次** `GET`；真正读数据始终走带权限检查的 `GET` 接口。

### 2. 既然有广播，为什么还是会有 `409` + `rebase`？

1. **编辑态故意暂缓拉取**（防止打断打字或拖节点时画布乱跳）；
2. **网络并发窗口**（`b1` 在路上时广播刚发出）；
3. **后台标签页跳过**（`if (document.hidden) return`）；
4. **Redis Pub/Sub 发后即忘，不保证必达**（断线期间会丢消息）。

### 3. 双闸门：怎么确保画布变更期间**绝不会**去拉远端？

核心在 `checkRemote()`（[canvas-sync.ts](../components/canvas/store/canvas-sync.ts)）：

- **第 1 道闸门（发 `GET` 之前）**：
  ```ts
  if (!requested || checking || stopped || state.saveStatus !== "saved" ||
    state.nodes.some(n => n.dragging || n.resizing)) return
  ```
  只要 `saveStatus !== "saved"`，或者有节点处于 `dragging` / `resizing`（拖动中还没变成 `pending`，必须单独查），直接 `return` 不发请求；同时 **`requested = true` 不会清掉**，等于记下一笔「欠账」。
- **第 2 道闸门（`GET` 回来之后，防竞态）**：
  ```ts
  const current = store.getState()
  if (stopped || !graph || !version || (current.version && current.version >= version)) return
  if (current.saveStatus !== "saved" || current.nodes.some(n => n.dragging || n.resizing)) {
    requested = true
    return
  }
  ```
  防止「发 `GET` 时空闲，响应飞了 100ms 期间用户刚好开始打字/拖动」：直接丢弃这份远端图并重新立起 `requested = true`。
- **何时还这笔「欠账」？**
  Store 订阅器盯着状态变化：
  ```ts
  if (state.revision !== prev.revision) changed()
  else if (requested && state.saveStatus === "saved") void checkRemote()
  ```
  一旦这轮编辑保存完、`saveStatus` 回到 `"saved"`，自动补拉一次最新图（若刚经历 `409 → rebase` 追平了版本，会被 `current.version >= version` 短路掉，不白跑）。

### 4. `state.saveStatus` 全部 9 个状态速查表

定义在 [canvas-store.ts](../components/canvas/store/canvas-store.ts)，顶部文案在 [infinite-canvas.tsx](../components/canvas/infinite-canvas.tsx)：

| 状态 | 顶部文案 | 什么时候进入 | 收到 SSE 会拉图吗？ | 关页拦截？ |
| --- | --- | --- | --- | --- |
| **`saved`** | 已同步 | 本地草稿已清空、服务端已确认 | **会**（且无拖动/缩放） | 放行 |
| **`pending`** | 待同步 | 刚编辑（200ms 写本地 / 800ms 发云端防抖中） | 不会（记 `requested`） | 拦截 |
| **`saving`** | 同步中 | `PATCH` 正在发送中 | 不会 | 拦截 |
| **`failed`** | 同步失败 | `429` / `408` / `5xx` 或网络异常，退避重试中 | 不会 | 拦截 |
| **`conflict`** | 版本冲突 | `EditConflict` 或 `409` 重试 2 次仍未收敛 | 不会（等人工裁决） | 拦截 |
| **`localError`** | 本地保存失败 | IndexedDB 读写失败（禁用或配额满） | 不会 | 拦截 |
| **`unauthorized`** | 请重新登录 | 服务端返回 `401`（失效或换账号） | 不会 | 拦截 |
| **`blocked`** | 同步失败 | 其他非重试类 `4xx`（参数非法或无权限） | 不会 | 拦截 |
| **`readonly`** | 已同步（只读页） | 同浏览器同用户第二个标签页未抢到 `navigator.locks` | 不会 | 放行 |

> 注意 `changed()` 在用户触发业务修改的**同一同步调用栈**就会立刻把 `saveStatus` 切到 `"pending"`，不等 200ms/800ms 定时器，所以紧随其后的 SSE 通知第一时间就会撞上第 1 道闸门。

---

## 延伸阅读

- [看懂画布并发控制-从短写队列到三方合并与冲突裁决.md](./看懂画布并发控制-从短写队列到三方合并与冲突裁决.md)
- [看懂画布增量更新-从离线编辑到网络恢复.md](./看懂画布增量更新-从离线编辑到网络恢复.md)
- [看懂BullMQ任务队列-从异步生图到父子任务.md](./看懂BullMQ任务队列-从异步生图到父子任务.md)
- [看懂MCP开发-从stdio子进程到Streamable-HTTP与画布直连.md](./看懂MCP开发-从stdio子进程到Streamable-HTTP与画布直连.md)
