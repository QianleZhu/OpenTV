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

领取任务后，Worker 还会拿到一把有时限的锁，并在执行期间续锁。如果进程崩溃，锁过期后 BullMQ 可以发现任务停滞，把它重新放回等待队列，超过允许次数则标记失败。[Worker 锁与停滞任务](https://docs.bullmq.io/guide/workers/stalled-jobs)解释了这个过程。

这就带出了一个和生图费用直接相关的问题，后面再看。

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

## 七、一个值得单独考虑的失败场景

假设供应商已接受生图请求，Worker 还没来得及保存图片就重启了。BullMQ 能把停滞的 Job 交给另一个 Worker，但它不知道供应商那边已经画到哪一步了。

如果新 Worker 从第一行重新提交生图，就可能为同一张图片付两次钱。

所以我会区分两个编号。

| 编号 | 用途 |
| --- | --- |
| OpenTV 的 `taskId` | 找到用户、剧集、目标片段和生成记录 |
| 供应商的 `providerTaskId` | 查询已经提交给供应商的那次生成 |

供应商返回任务编号后就保存。恢复执行时，已有编号就继续查询；图片已经生成、只有转存失败，就重试转存。请求已发出却没拿到编号时，要看供应商能否按请求标识查回结果，不能仅凭网络超时认定生成失败。

## 八、回到最开始的那两句对话

“把第三幕改成雨夜。”主 Agent 提交图片任务，拿到 `task_001`，结束本轮。

“第四幕的配音也换一下。”主 Agent 提交音频任务，拿到 `task_002`。两个任务进入各自的队列。配音先完成，就先更新第四幕的试听卡片。

等图片生成完，第三幕出现候选预览。用户可以直接应用，也可以接着说“把这张图做成五秒的视频”。这时 Agent 读取 `task_001` 的结果，把候选图片地址交给视频生成工具。

在这条链路里，**任务编号把一次已经结束的对话、一次仍在进行的生成和一次未来的编辑连在了一起。**
