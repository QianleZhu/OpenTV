# 创意画布第一阶段 · 增量保存与受控状态

2026-12-14 · 单人编辑方案。Zustand 管理受控图，IndexedDB 持久化待同步批次，服务端按版本合并增量。

## 1. 数据流

每个画布实例用 zustand/vanilla 的 createStore 从页面初始图创建一次。Context 提供稳定的 store 引用，组件通过 useStore 选择所需状态。切换项目按 projectId 重建。zustand 需要声明为直接依赖。

| 状态 | 归属 |
| --- | --- |
| nodes、edges、图操作、保存状态、服务端版本 | 项目级 Zustand store，React Flow 接收受控数组 |
| 节点测量、连接手势、视口变换 | React Flow，视口在移动结束后单独记忆 |
| 分镜、资产、生成中标记 | 独立业务数据，保留 storyboard-store，避免随图重复写入 |
| 输入法组合、悬浮、弹窗 | 组件局部状态 |

画布视图订阅数组，保存指示器只订阅状态，Agent 只订阅所需选中 ID。待写集合和在途批次由项目级保存逻辑持有，不驱动整个画布渲染。

[React Flow 官方示例](https://reactflow.dev/learn/advanced-use/state-management)展示受控数组与 change 回调。OpenTV 的 [画布入口](../../components/canvas/infinite-canvas.tsx)既有直接 setNodes，也有节点和 Agent 通过 useReactFlow 写入。直接写入改走 store action。当前安装版受控模式中，实例的批量写入经差异计算进入 onNodesChange / onEdgesChange，先通过回调收口。每次变更只在应用到 store 时记录一次。跨节点和边的业务操作逐步合为单次 action。

## 2. 从变更到请求

[tldraw RecordsDiff](https://github.com/tldraw/tldraw/blob/main/packages/store/src/lib/RecordsDiff.ts)按记录 ID 合并增删改。[TLLocalSyncClient](https://github.com/tldraw/tldraw/blob/main/packages/editor/src/lib/utils/sync/TLLocalSyncClient.ts)写入前取走当前队列，后续编辑进入新队列。该实现写 IndexedDB，失败后安排全量写入。OpenTV 使用 HTTP 和版本条件，保留失败批次。

建议以节点和边为单位，PATCH /api/projects/{projectId}/canvas。首次加载继续读取完整图。

~~~json
{
  "batchId": "batch-001",
  "baseVersion": "2026-12-14T01:00:00.000Z",
  "nodes": { "upsert": [{ "id": "a", "type": "text", "position": { "x": 10, "y": 20 }, "data": { "content": "新内容" } }], "remove": [] },
  "edges": { "upsert": [], "remove": ["e1"] }
}
~~~

- 对受影响 ID 保留批次开始时是否存在和最新记录。新增后删除抵消，已有记录修改后删除只发删除，多次修改只发最终记录。若新增已发出，后续删除进入下一批。
- 同 ID 整条替换。[脱组](../../components/canvas/infinite-canvas.tsx)清除 parentId、extent，[视频拆解](../../components/canvas/nodes/video-script-node.tsx)清除 prompt。JSON 会省略 undefined，浅合并会保留旧值。代价是移动长文本节点也发送该节点正文。
- 选中、拖动中标记和自动测量不落库，保留用户设置的尺寸。拖动中只更新受控视图，结束后提交最终位置。删除节点同步处理关联边。替换保留原位，新增按画布顺序追加，保证父组先于子节点。若存在插入或重排，结构变更时附有序 ID 列表。

### 2.1 在 Zustand 写入时累积 PendingDiff

每个项目持有 pending 和 inFlight 两份独立批次。每份按节点、连线分别维护 Map，键为记录 ID。每项保存 existedBefore（本批开始时是否存在）和 current（最新完整记录，删除为 null）。记录采用不可变更新，避免后续编辑改到已发出的内容。

每次 action 根据变更前后的受影响记录更新 pending。首次触碰 ID 时记下起始状态，以后只覆盖 current。提交时遍历待写 ID 即可。连续修改同一节点一千次，待写集合中仍只有一项。

| 批次开始 | 批次结束 | 发送内容 |
| --- | --- | --- |
| 不存在 | 存在 | upsert 最新记录 |
| 不存在 | 不存在 | 从 pending 移除，整批为空时取消定时器 |
| 存在 | 存在 | upsert 最新记录，包括删除后以同 ID 重建 |
| 存在 | 不存在 | remove 该 ID |

例如 A 连续从 x=100 移到 200、300、400，期间新增 B 又删除 B，最终只发送 x=400 的 A。撤销历史单独按用户操作分组，保存批次可以跨越多次操作。

### 2.2 交互结束与发送时机

[tldraw 本地写入调度](https://github.com/tldraw/tldraw/blob/main/packages/editor/src/lib/utils/sync/TLLocalSyncClient.ts#L352)从首条变化开始计时，后续变化不重置 350ms 定时器。持续拖动时可多次写入 IndexedDB。OpenTV 通过 HTTP 保存，采用以下初始参数降低请求频率。

- 拖动和缩放节点期间实时渲染，结束时收集所有受影响节点的最终位置、尺寸及分组关系。发送时直接使用批次内记录，避免重新读取画布时带入下一次拖动的中间位置。
- 文本等连续编辑即时合并。首次待写时启动 5 秒上限，每次有效变更重置 800ms 防抖。任一到期即请求发送，另一个定时器取消。5 秒约束调度等待时间，网络耗时另计。
- 编辑框失焦时提前触发提交。返回工作区时调用 flush()，等待在途及待写批次完成。依赖分镜数据的生成另行等待分镜 PATCH。

### 2.3 IndexedDB 驱动的远端同步

**PATCH 只能发送 IndexedDB 已提交的 inFlight 批次。** baseVersion 表示上次确认的服务端版本，batchId 标识基于该版本提交的具体增量。同一版本下可以有多次本地编辑。

1. **本地写入**。按用户和项目隔离草稿。内存 Map 收集新编辑，200ms 节流后合入 IndexedDB 的 pending。每次读改写使用同一事务，按顺序提交。事务完成才释放对应内存变更，期间的新编辑另行累积。失败时保留内存修改并提示本地保存失败，禁止绕过本地存储发送。
2. **准备批次**。云端调度到期时先提交尚未落盘的编辑。若已有 inFlight，优先重发原批。否则在一个读写事务内从 pending 生成包含 batchId、baseVersion、nodes、edges 的固定请求体，写入 inFlight 并清空 pending。空批次不发送。等待事务完成后发送已提交的请求体，不再读取实时节点拼装请求。
3. **确认批次**。同一项目串行发送。收到成功响应后，在同一事务中核对当前 inFlight.batchId、更新 baseVersion 并清除对应 inFlight，保留最新 pending。确认事务失败时优先重试本地确认，暂停下一批。刷新后仍可按原批重试。只有内存、pending 和 inFlight 都清空才显示已同步。
4. **连续编辑**。例如 v10 上提交批次 B1 将 A 移到 x=300，在途期间又移到 x=500。断线重试仍发送 B1 的 x=300。收到 v11 后，下一批 B2 才以 v11 提交 x=500。第一批新增、第二批删除同一节点时同理，不能跨未确认批次抵消。

### 2.4 网络异常与刷新恢复

- 临时失败（断网、超时、5xx）保留原批，按 2、4、8、16、30 秒退避，基准上限 30 秒，加入 ±20% 随机抖动。429 优先遵守 Retry-After。普通编辑继续本地保存，不重置退避。
- 定时到期、浏览器 online 和手动重试共用一个入口，最先触发者取消其余等待，已有请求时不重复发送。离线仍保留低频重试。仅在服务端确认后重置退避。没有待同步数据时不探测。
- 400、403、409 停止自动重试并保留草稿。401 等待原用户重新登录。冲突时保留本地内容供用户处理，不用最新版本强行覆盖。
- 刷新时先读取服务端图及当前用户草稿。版本相同则依次应用 inFlight、pending，优先确认原批。版本不同时，若服务端 lastBatchId 匹配 inFlight，按成功处理后再恢复 pending，否则进入冲突处理。恢复过程不重复记入增量。
- 本地只存增量，离线刷新需要等待服务端基础图。浏览器意外关闭可能丢失尚未提交到 IndexedDB 的编辑。同一用户打开同一项目的多个标签页时，建议仅允许一个标签页写入草稿，其他页只读，避免混合不同页面的编辑。

参考 [RxDB 网络恢复等待](https://github.com/pubkey/rxdb/blob/master/src/plugins/replication/replication-helper.ts#L65)、[Firestore 退避调度](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/remote/backoff.ts) 和 [Replicache 操作确认](https://doc.replicache.dev/reference/server-push)。时间参数为 OpenTV 的初始建议值。

## 3. 服务端边界

建议给 Canvas 增加可空 lastBatchId 并配套 Prisma 迁移。页面加载返回该字段。鉴权后先识别重复批次，匹配时直接返回当前成功版本。新批次将 graph、updatedAt、lastBatchId 原子写入。条件更新未命中时重读 lastBatchId，若是同批已提交则返回成功，其余返回 409。仅保留最近一次确认，适用于单写者串行提交。

[现有接口](../../app/api/projects/[projectId]/canvas/route.ts)读取版本后单独 upsert。建议沿用项目访问检查，用 zod 校验增量，读当前图合并后按 projectId 和 updatedAt 条件更新并返回本次写入版本，未匹配返回 409。缺失画布按空图首次创建。沿用 Canvas.graph 可减少传输与客户端序列化，数据库仍读写整份 JSON。若目标包括数据库逐条更新，需将节点、边拆表，另行评估现有图读取与导出路径。

## 4. 保存反馈与分镜

区分未保存、保存中、已保存、失败重试和冲突。返回工作区前等待两路写入完成，失败留在当前页。未保存时启用浏览器离开提示。视口建议按用户和项目在本地记忆。

[分镜缓存](../../components/canvas/nodes/storyboard-store.ts)合并 600ms 后 PATCH，12 秒轮询替换记录。轮询需保留未确认字段，旧读取不能覆盖新写入。单格与整组生成前等待相关分镜和引用资产写入，失败阻止该次生成。资产设定图接口直接接收提示词，单独核对输入来源。

## 5. 实施与验收待办

- [ ] 模拟 IndexedDB 事务延迟和失败，验证提交前没有网络请求，确认旧批不会覆盖新编辑。
- [ ] 验证退避和 online 同时触发只发送一次，服务恢复但没有 online 事件也能续传。
- [ ] 验证发送前刷新、服务端写入后丢响应、本地确认失败后刷新，原批只生效一次。

- [ ] 使用模拟时钟验证连续输入触发 5 秒上限、停止输入 800ms 后提交、失焦提前提交且定时器不重复发送。
- [ ] 延迟新增响应并立即删除同一节点，分别验证成功后补删、明确失败后抵消、响应丢失时保留两批。

- [ ] 迁移受控图，验证拖动、文本、Agent、脚本建组和生成回填都能进入同一变更入口，选择不触发保存。
- [ ] 实现增量合并，验证连续移动、清空字段、脱组、父子顺序、删点删边和新增后删除。
- [ ] 接入 PATCH 与条件更新，验证刷新还原、旧版本拒写、在途编辑、失败重试和响应丢失。
- [ ] 对同一真实画布比较拖动和批量建组的请求字节数、序列化耗时与渲染次数，据此判断是否单独发送位置。
- [ ] 接入保存反馈、离开提示和分镜写入等待，覆盖旧轮询、延迟 PATCH 与生成失败拦截。
