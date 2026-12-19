# 看懂 BullMQ 任务队列：从异步生图到父子任务

> 我在 OpenTV 的时间轴里选中第三幕，让 Agent 把白天的街道改成雨夜。图片还没生成，我又想问一句，“第四幕的配音也能换一下吗？”
>
> 如果生图工具要等一分钟才返回，这一分钟里，究竟是谁在等？把任务放进队列以后，图片又怎么回到原来的对话里？

## 一、写了 await，为什么还得等？

假设 Agent 调用了这样一个工具。

```ts
// 生成选中片段的候选图片
async function regenerateImage(clipId: string, prompt: string) {
  const url = await generateImage(prompt)
  return { clipId, url }
}
```

等待网络响应时，Node.js 可以继续处理其他请求。但这次工具调用还没返回，依赖它的下一步推理也就没法开始。如果聊天面板在本轮结束前禁用输入框，用户就得跟着等。

这里其实有两个不同的问题。

- “你接到我的生图请求了吗？”提交成功就能回答。
- “图画好了吗？给我看看。”得等生成结束才能回答。

把这两个时间点分开，工具就可以先交给用户一个任务编号。后面无论是看进度、取图片，还是把这张图拿去生成视频，都用这个编号找到同一次生成。

## 二、一张图片经过了哪些进程？

BullMQ 是一个 Node.js 任务队列库。在 OpenTV 的设计里，Next.js 和后台 Worker 各自引入 BullMQ，连接同一个 Redis。两边用相同的队列名和前缀找到彼此的任务。

```mermaid
sequenceDiagram
    participant A as Next.js / Agent
    participant R as Redis
    participant W as 图片 Worker
    participant M as 生图服务
    A->>R: Queue.add 提交第三幕生图任务
    R-->>A: 入队成功，返回任务编号
    Note over A: 本轮对话可以结束，用户可以追问
    W->>R: 领取任务
    R-->>W: 返回提示词和片段 ID
    W->>M: 请求生成雨夜街道
    M-->>W: 返回图片地址
    W->>R: 保存返回值，标记完成
```

这里有四个常见的名字，读代码时可以对照着看。

| 名字 | 在这次生图里做了什么 |
| --- | --- |
| Queue | Next.js 用它把任务放进名为 `image` 的队列 |
| Job | 记录这次生成的参数、进度、状态和返回值 |
| Worker | 领取任务，执行我们写的生成函数 |
| QueueEvents | 让另一个进程也能听到队列里的进度、完成和失败事件 |

### 提交任务

先看一个只用 Redis 的最小示例。代码里的 `generateImage` 代表项目自己的生图函数。

```ts
import { Queue } from "bullmq"

const connection = { host: "localhost", port: 6379 }
const images = new Queue("image", { connection })

// Agent 和编辑器菜单都可以通过这个入口提交任务
async function submitImage(clipId: string, prompt: string) {
  const job = await images.add("generate_image", { clipId, prompt })
  return { taskId: job.id, status: "submitted" }
}
```

第一次看这段代码时，很容易把 `image` 和 `generate_image` 搞混。前者是队列名，决定哪些 Worker 能领到这份工作。后者是 Job 名，Worker 可以根据它选择处理函数。

即使 Worker 还没启动，只要 Redis 可用，[`Queue.add()` 也可以成功](https://docs.bullmq.io/guide/queues)。这就是为什么“已提交”和“正在生成”在界面上应该分开显示。

### 执行任务

另一个 Node.js 进程里运行着图片 Worker。

```ts
import { Worker } from "bullmq"

const connection = { host: "localhost", port: 6379 }

// 同一实例最多同时处理三份图片任务
const worker = new Worker("image", async (job) => {
  const { clipId, prompt } = job.data
  await job.updateProgress({ stage: "正在生成图片" })
  const url = await generateImage(prompt)
  return { clipId, url }
}, { connection, concurrency: 3 })
```

刚才那个耗时一分钟的 `await` 还在，只是现在由 Worker 等。它会占用这个 Worker 的一个并发位置，聊天请求已经可以结束了。

如果有十张图片排队，前三张可以同时开始。其中一张先完成，空出来的位置就能接第四张。再启动一个同样配置的 Worker，两个实例合计就能同时处理六张。供应商如果只允许三个并发，还需要限制[整个队列的并发数](https://docs.bullmq.io/guide/queues/global-concurrency)。

## 三、Worker 怎么知道来了新任务？

空闲时，Worker 可以通过 Redis 的阻塞等待机制等新任务，无需自己写一个不断查询的定时器。领取任务时，BullMQ 通过 Redis 脚本把关键状态变更放在一次原子操作里完成。

拿三张图片、两个执行位置举例。表格只表示每组有哪些任务，省略 Redis 内部的排列顺序。

| 时刻 | 等待中 | 执行中 | 已完成 |
| --- | --- | --- | --- |
| 三张图片刚入队 | A、B、C | 空 | 空 |
| 两个位置被占用 | C | A、B | 空 |
| B 先完成，C 补上 | 空 | A、C | B |
| 全部完成 | 空 | 空 | A、B、C |

Redis 里，等待中和执行中的任务 ID 通常放在列表里，完成和失败的任务 ID 放在有序集合里，每个 Job 的参数、返回值等数据保存在 Hash 里。队列事件另有一条 Stream。

### 图片要画一分钟，锁只有 30 秒，够用吗？

回头看表格第二行。A 和 B 都在执行中，如果处理 A 的进程突然退出，Redis 里的 A 还在执行中。另一个 Worker 怎么知道 A 是画得慢，还是已经没人管了？

BullMQ 给每个正在执行的 Job 单独加一把有期限的锁，也叫租约。即使 A 和 B 由同一个 Worker 并发处理，它们也各有一把锁。领取 A 时，BullMQ 在同一段 Redis 脚本里把 A 移入执行中，并写入类似这样一条记录。这里简化了项目的键前缀。

```redis
SET bull:image:A:lock token_1 PX 30000
```

`token_1` 标识这一次领取，`PX 30000` 表示这条记录在 30 秒后过期。**30 秒限制的是锁多久没续期，图片可以画得更久。**

OpenTV 创建 Worker 时沿用了 BullMQ 的默认锁配置。

| 配置 | 默认值 | 作用 |
| --- | --- | --- |
| `lockDuration` | 30 秒 | 领取或续锁成功后，锁还能保留多久 |
| `lockRenewTime` | 15 秒 | Worker 自动安排续锁的时间参数 |
| `stalledInterval` | 30 秒 | 多久检查一次停滞任务 |
| `maxStalledCount` | 1 次 | 同一个 Job 因失锁最多能重新排队几次 |

假设第 15 秒续锁成功，锁的到期时间就从第 30 秒推到了第 45 秒。只要 Worker 持续续锁，哪怕两分钟后才拿到图片，也能正常提交结果。平时写的 `await gateway.pollTask(...)` 在等网络响应，Node.js 的事件循环仍然有机会执行续锁定时器。

如果第 20 秒进程崩溃了呢？假设最后一次续锁发生在第 15 秒，到了第 45 秒，Redis 会让这把锁过期。A 还在执行中，要等运行中的 Worker 做[停滞检查](https://docs.bullmq.io/guide/workers/stalled-jobs)，发现 A 已经没有锁，才会把它重新排队。按上面的默认配置，A 再次因失锁停滞就会失败。

### 锁已经会过期，为什么还要存一个 token？

还有一种情况，处理 A 的进程一直活着，只是长时间执行同步计算，错过了续锁。等它缓过来，另一个 Worker 已经接手了 A。

| 时刻 | Redis 里 A 的锁 | 发生了什么 |
| --- | --- | --- |
| 第一次领取 | `token_1` | Worker 1 开始生图 |
| 锁过期 | 无 | Worker 1 没能及时续锁 |
| 停滞检查后重新领取 | `token_2` | Worker 2 接手 A |
| 旧结果返回 | `token_2` | Worker 1 拿着 `token_1` 尝试提交完成 |

最后一步，BullMQ 在 Redis 脚本里比对 token。两个值对不上，Worker 1 就不能删掉 Worker 2 的锁，也不能把这个 Job 标成完成。

但如果 Worker 1 已经把生图请求发给了供应商，Redis 拒绝它提交完成状态，供应商那边的图片照样可能画完并计费。第七节再看 OpenTV 怎么处理这笔费用。

### Worker 已经空闲了，为什么第六张图还在排队？

假设我一次提交了六张图。前三张同时开画，一秒后都画完了。接下来明明空出了三个位置，Worker 却只领走了第四张和第五张。第六张还要等多久？

先看两个容易混在一起的配置。OpenTV 的 [图片 Worker](../lib/workflow/tasks/queue.ts) 目前只配了并发数 3。为了看清限流怎么生效，我们给它加一个假设的限制，每 10 秒最多启动 5 个 Job。

```ts
// 同时最多处理三张图，同一队列共享每个窗口的五次启动额度
const worker = new Worker("image", processImage, {
  connection,
  concurrency: 3,
  limiter: {
    max: 5,
    duration: 10_000,
  },
})
```

假设每张图都恰好花一秒，队列里也没有其他任务。

| 时刻 | 新领取的图片 | 正在处理的数量 | 当前窗口已用额度 |
| --- | --- | ---: | ---: |
| 第 0 秒 | A、B、C | 3 | 3 / 5 |
| 第 1 秒 | D、E | 2 | 5 / 5 |
| 第 2 秒 | 无 | 0 | 5 / 5 |
| 第 10 秒 | F | 1 | 1 / 5 |

**任务完成会腾出并发位置，已经用掉的启动额度要等窗口到期才会重置。** 所以第 2 秒，三个位置全空了，F 还得等大约 8 秒。换成 OpenTV 当前的配置，第 1 秒就能把 D、E、F 一起领走。

### 三台机器怎么知道还剩几个名额？

假设三台机器各跑一个图片 Worker，连接同一个 Redis，使用相同的键前缀、队列名和限流配置。每个 Worker 都有三个并发位置，总共九个。它们共享 Redis 里的同一个计数器，每个窗口合计只能启动五个 Job。

沿用前面简化的 Redis 键名，图片 A 的锁是 `bull:image:A:lock`，整条图片队列的计数器是 `bull:image:limiter`。A 完成时释放自己的锁，队列计数器继续保留。

看 BullMQ 源码时，可以从 `moveToActive` 顺着读到 `getRateLimitTTL` 和 `prepareJobForProcessing`。把这几个 Lua 脚本里和限流有关的逻辑放在一起，大致是这样。

```lua
-- 领取前先查整条队列在当前窗口用掉了多少额度
local count = tonumber(redis.call("GET", limiterKey) or 0)
if count >= maxJobs then
  -- 达到上限就告诉 Worker 还要等多少毫秒，任务留在队列里
  local ttl = redis.call("PTTL", limiterKey)
  if ttl > 0 then
    return {0, 0, ttl, 0}
  end
end

-- 省略挑选任务和移入 active 的逻辑，只有领到任务才计数
if jobId then
  local used = redis.call("INCR", limiterKey)
  -- 第一张图开启窗口，后面的图不会把到期时间往后推
  if used == 1 then
    redis.call("PEXPIRE", limiterKey, duration)
  end
end
```

为什么要把检查和领取放进同一次 Lua 脚本执行？假设计数已经到了 4，只剩最后一个名额。如果三个 Worker 分别先读再加，三个都可能读到 4，各领一个任务，最后计数就到了 7。Redis 原子执行脚本时，第一个 Worker 领完任务把计数加到 5，后两个再检查就只能拿到剩余等待时间。

这个固定窗口从第一张图被领取时开始。五个名额可以很快用完，也可能分散在十秒里，配置本身并不保证每两秒均匀地发出一次请求。

### 生图任务启动一次，供应商会收到几次请求？

回到第三幕那张雨夜街景。Worker 领到一个 Job，向供应商提交一次生图请求，随后轮询十次才拿到图片。BullMQ 的计数器只加了 1，供应商却收到了 11 次请求。

所以接入模型前要先看清楚配额怎么算。如果只限制提交生图的频率，每个 Job 又恰好提交一次，队列限流就能直接派上用场。如果轮询也计入配额，或者图片和视频队列共用同一把 API Key 的请求额度，还得在调用供应商的地方统一计数。

## 四、Worker 的 return 到底返回给了谁？

提交任务的 HTTP 请求早就结束了，Worker 里的 `return { clipId, url }` 怎么可能再回到那个请求里？

答案是 BullMQ 会把处理函数的返回值记录在 Job 的 `returnvalue` 上。取结果有两种常用方式。

### 主动查结果

```ts
// 页面刷新或用户追问时，用任务编号找回结果
async function getImageResult(taskId: string) {
  const job = await images.getJob(taskId)
  if (!job) return { status: "missing" }
  const status = await job.getState()
  return { status, result: job.returnvalue }
}
```

### 监听完成事件

```ts
import { QueueEvents } from "bullmq"

const events = new QueueEvents("image", { connection })

// 在服务端接收整个图片队列的完成事件
events.on("completed", ({ jobId, returnvalue }) => {
  console.log("图片已生成", jobId, returnvalue)
})
```

[`QueueEvents` 使用 Redis Streams](https://docs.bullmq.io/guide/events)，它能收到其他 Worker 产生的事件。浏览器不直接连接 Redis。OpenTV 可以由服务端把事件转发到对应项目、剧集的 SSE 连接，前端根据任务编号更新原来的卡片。

还有一个方法叫 `job.waitUntilFinished(events)`。它会返回一个等待任务结束的 Promise。如果主 Agent 在工具里再次 `await` 它，用户就又要等到出图才能结束这轮对话了。

### 为什么 OpenTV 还要存一份 PostgreSQL？

想象一下，用户提交生图后关掉页面，第二天才回来。此时 SSE 连接已经换了，事件流可能被裁剪，完成的 Job 也可能按保留策略清理了。用户仍然希望能看到昨天生成的图片。

因此我会让 Worker 按这个顺序交付结果。

1. 将生成的图片转存到 OSS，获得可长期引用的素材地址。
2. 在 PostgreSQL 中一起保存候选素材、任务结果和完成状态。
3. Worker 返回结构化结果，BullMQ 完成 Job。
4. 服务端收到完成事件，向前端推送任务编号、目标片段和候选素材。

这样即使用户错过推送，刷新后也能从业务库拿到结果。用户说“用刚刚那张图生成视频”时，Agent 也可以通过任务编号查到同一份素材。BullMQ 官方在[任务返回值](https://docs.bullmq.io/guide/returning-job-data)里也建议把重要结果的保存放在任务处理函数中。

## 五、父子任务是同一个 Worker 执行的吗？

**父任务和子任务各自都是队列里的 Job。父子关系决定谁要等谁，队列名决定哪些 Worker 可以领取任务。**

假设要生成三张场景图片，等三张都完成后汇总。可以用 `FlowProducer` 一次性描述这组依赖。

```ts
import { FlowProducer } from "bullmq"

const flow = new FlowProducer({ connection })

// 三张图彼此独立，汇总任务依赖全部图片
await flow.add({
  name: "collect_images",
  queueName: "production",
  children: ["A", "B", "C"].map((sceneId) => ({
    name: "generate_image",
    queueName: "image",
    data: { clipId: sceneId, prompt: "生成场景 " + sceneId },
  })),
})
```

提交后，队列里一共有四个 Job。

```text
production 队列
└── 汇总图片    waiting-children

image 队列
├── 图片 A      waiting
├── 图片 B      waiting
└── 图片 C      waiting
```

最容易想反的是执行顺序。创建时父任务写在最外层，真正先执行的是三个子任务。

```mermaid
flowchart LR
    A[图片 A] --> P[汇总图片]
    B[图片 B] --> P
    C[图片 C] --> P
    P --> R[按场景 ID 回填]
```

等待期间，父任务留在 Redis 的 `waiting-children` 状态，**不占用 Worker 并发位置**。子任务都成功后，汇总任务才变得可执行。监听 `production` 的 Worker 这时才能领取它。

```ts
// 读取子任务返回值，按片段 ID 关联图片
const collector = new Worker("production", async (job) => {
  const results = await job.getChildrenValues()
  return { images: Object.values(results) }
}, { connection })
```

`getChildrenValues()` 的结果以子任务的 Job 键为索引。B 可能比 A 先完成，所以回填图片时要用返回值中的 `clipId` 找目标，不能把第一个结果当成第一幕。

如果四个 Job 都放进同一个队列，由一个并发数为 1 的 Worker 按 `job.name` 分派处理函数，也能顺序执行完。反过来，如果父任务先占住唯一的执行位置，然后在处理函数里逐个等待同队列子任务，子任务就永远拿不到空闲位置。

这就是 [BullMQ Flows](https://docs.bullmq.io/guide/flows) 里等待依赖和在函数里直接 `await` 的关键区别。实际做批量生图时，还要明确子任务最终失败后，是让父任务失败，还是允许它汇总成功的图片并列出缺失场景。

## 六、剧本还没写完，怎么提前知道有多少个子任务？

OpenTV 先生成剧本，之后才知道这一集有几幕、哪些角色需要定妆。这里可以把“写剧本”和“汇总图片”看成两个不同的步骤。

我倾向于让 LangGraph 负责剧本、定妆、插画、配音的业务顺序。进入插画阶段后，才根据最新剧本构建一组 BullMQ 图片任务，父任务只负责汇总本批图片。汇总完成后，后台调度程序再恢复对应的生产线程。

```text
LangGraph 写剧本、等待确认
    ↓
读取确认后的剧本，得到 3 个场景
    ↓
BullMQ 执行 3 个图片 Job → 1 个汇总 Job
    ↓
保存本批结果，恢复对应的 LangGraph 生产线程
    ↓
进入下一阶段
```

BullMQ 也支持让正在运行的 Job 动态添加子任务。父任务要先记录下一步，再调用 `moveToWaitingChildren(token)`。如果成功进入等待状态，处理函数需要抛出 `WaitingChildrenError` 通知 Worker 交还执行位置。父任务重新被领取时，处理函数会从头进入，需要根据保存的步骤继续。具体写法见[分步执行任务](https://docs.bullmq.io/patterns/process-step-jobs)。

对于已经有 LangGraph 的生产管线，让图保存业务阶段、让 BullMQ 处理批次依赖，就不用在两个地方都维护“剧本之后该做什么”。

### 等十张图片时，父任务的锁要一直续吗？

OpenTV 用 LangGraph 保存生产进度。生产 Worker 提交十个图片子任务后，在 `collect` 节点调用 `interrupt()`。程序保存检查点，把 PostgreSQL 里的生产任务标成 `waiting`，随后处理函数返回。BullMQ 结束本次 Job，释放它的锁和执行位置。十张图片各自在被领取时加锁。

等图片任务全部结束，`wakeParent()` 会重新调度生产任务。假设这次生产的 `taskId` 是 `prod_1`，第一次执行和恢复时的编号就像这样。

| | 第一次执行 | 恢复执行 |
| --- | --- | --- |
| PostgreSQL 任务 ID | `prod_1` | `prod_1` |
| BullMQ Job ID | `prod_1-0` | `prod_1-1` |
| LangGraph 线程 ID | `production-prod_1` | `production-prod_1` |

这里的后缀来自 OpenTV 的 `attempt`，正常恢复也会递增。新 Job 领取新锁，通过相同的线程 ID 找回检查点。前面讲的失锁接管则会沿用同一个 Job ID，换掉这次领取的 token。

## 七、Worker 重启，会为同一张图付两次钱吗？

假设供应商已接受生图请求，Worker 还没来得及保存图片就重启了。BullMQ 能把停滞的 Job 交给另一个 Worker，但它不知道供应商那边已经画到哪一步了。

如果新 Worker 从第一行重新提交生图，就可能为同一张图片付两次钱。

所以我会区分两个编号。

| 编号 | 用途 |
| --- | --- |
| OpenTV 的 `taskId` | 找到用户、剧集、目标片段和生成记录 |
| 供应商的 `providerTaskId` | 查询已经提交给供应商的那次生成 |

OpenTV 的 [providerRequest](../lib/workflow/tasks/provider.ts) 在供应商返回编号后立即保存它。[Worker 重新领取作业](../lib/workflow/tasks/queue.ts)时，如果数据库里的任务仍是 `running`，并且已经有 `providerTaskId`，就用这个编号继续查询原来的生成请求。

如果供应商已经受理，进程却在保存编号前退出，接手的 Worker 就没法仅凭本地记录判断这张图有没有开始画。当前实现会把这条缺少编号的运行中任务标为失败，提示用户核对。**手动点击重试会清空供应商编号并重新提交**，所以这一步要先看供应商那边的生成记录。

## 八、回到最开始的那两句对话

“把第三幕改成雨夜。”主 Agent 提交图片任务，拿到 `task_001`，结束本轮。

“第四幕的配音也换一下。”主 Agent 提交音频任务，拿到 `task_002`。两个任务进入各自的队列。配音先完成，就先更新第四幕的试听卡片。

等图片生成完，第三幕出现候选预览。用户可以直接应用，也可以接着说“把这张图做成五秒的视频”。这时 Agent 读取 `task_001` 的结果，把候选图片地址交给视频生成工具。

在这条链路里，**任务编号把一次已经结束的对话、一次仍在进行的生成和一次未来的编辑连在了一起。**
