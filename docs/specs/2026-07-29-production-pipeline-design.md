# 生产型管线设计（Production Pipeline — LangGraph + Remotion）

> 日期：2026-07-29
> 状态：**设计对齐完成，尚未落地代码**（这是开发蓝图，后续照此分阶段实现）
> **修订 2026-07-31**：本文初稿写于部署方案落地之前，多处选型标着「待定，强依赖最终部署环境」。
> 7-30/31 部署已落地（自有服务器 + Docker Compose + GitHub Actions 就地构建，见 [README.md](../../README.md)
> 与 [.github/workflows/deploy.yml](../../.github/workflows/deploy.yml)），那个前提现在有答案了，于是补了四处：
> ① 队列 / cron / worker 从「待定」收敛为结论（§3.2、§3.4、§9）；② 新增 §3.6 —— 无人值守运行怎么拿到
> AI 凭证（初稿漏了，而现有的 `withProjectAi` 焊死在 HTTP 请求路径上，cron 用不了）；③ §3.1 状态机补
> worker 崩溃/部署重启的恢复路径（初稿的 `running` 是个死胡同）；④ 新增 §3.7 —— 这台机器的资源天花板
> 以及由它反推出的设计限制（初稿完全没有资源视角，而渲染并发、磁盘都会先于 AI 供应商限制撞墙）。
> 原有结论一律保留，改动处都注明了为什么改。
> 关系：**取代** [2026-07-24-canvas-dual-form-architecture.md](2026-07-24-canvas-dual-form-architecture.md) 第 6、7 节里「生产管线用现有 DAG 引擎」的旧结论——那套拖拽式 DAG 引擎已于 2026-07-29 连同 `content_object`/`workflow_*` 表一并删除（commit `6a581b9`）。本文是生产形态的独立设计。
> 前置：创作型画布见双形态 spec；LangGraph 已在创作侧脚本节点用起来了（[lib/script/storyboard.ts](../../lib/script/storyboard.ts)），可参考。

---

## 0. 一句话

**生产形态 = 每种视频类型一张「开发期定制」的 LangGraph 工作流图（worker），跑在一套后台任务基建上（队列 + 持久化运行记录 + checkpointer + resume），由 cron / 表单 / 一个上层「调度 + 创作顾问」Agent 三种入口触发；所有类型的产物都写进一份统一的「剪辑文档」，右侧用 Remotion Player 实时预览、人工可做基础编辑，最后用 Remotion Renderer 进程外导出成片。无人值守与人在环的差别，只是图里放不放 `interrupt()`。**

---

## 1. 背景与范围

- **创作型画布**（人在环、追质量、一次做一条精品）已在建，不在本文范围。
- **生产型管线**（效率优先、无人值守、走量）是本文范围。典型场景：
  - **营销号 / 图文视频**：cron 定时触发，自动上网找素材/信息 → 生成动画视频，**零人工输入**。
  - **配音视频**：给定文案 → 配图 + TTS + 字幕 → 成片。
  - **故事视频**：人工给一个大概主题/想法 → 展开成脚本 → 成片，中途可能要人确认大纲。
- **两种形态除素材库外完全独立**（双形态 spec 的铁律）——本文的图、节点、编排、数据模型、UI、Agent 都独立于创作侧,不为复用而耦合。共享的只有:素材库(`Asset` + [lib/assets/store.ts](../../lib/assets/store.ts))、Evolink client + 模型注册表([lib/ai](../../lib/ai/))这两个**外部依赖**。

---

## 2. 核心决策

### 2.1 每种类型 = 一张开发期定制的 LangGraph worker 图

- 「做一种新类型的视频」= 开发者写一张新的 LangGraph `StateGraph`：它自己的 state、自己的节点、自己的工具（营销号要 web 搜索工具，配音视频要 TTS 工具，各不相同）。
- **是开发期定制，不是运行期动态组装**。运行期用户只是「选类型 → 填参 → 跑」,或 cron 直接拉起。运行期让 Agent 临时拼工作流是另一个数量级的难度，且与「无人值守要稳」矛盾——**明确不做**。
- 每张图内部实现自由（顺序/条件/fan-out/反思回环随便），但**对外产出必须收敛到统一的剪辑文档**（见 2.5）。

### 2.2 三种驱动模式统一为「interrupt 可选」

自主 / 人给主题 / 人在环，**不是三套架构，是同一个图模型里 `interrupt()` 放不放、放几个**：

| 模式 | interrupt | 触发 | 例子 |
|---|---|---|---|
| 全自主 | 0 个 | cron | 营销号:爬信息→成片,一路跑完 |
| 人给种子 | 起点要一个输入 | 人(表单/聊天) | 故事视频:人给主题→自动跑 |
| 人在环 | 中途 1~N 个 | 人 resume | 关键步骤(选大纲/审样片)停下等人 |

同一个运行时(LangGraph + checkpointer + 运行记录),差别只在 interrupt 的位置。**HITL 与否由开发这张图时自行决定**。

### 2.3 双层 Agent:调度器 + 创作顾问(两顶帽子,工具边界隔开)

Agent 分**两层**,别混:

- **下层:worker 图**(2.1 那些)——「一个 Agent 工作流」指的就是它。
- **上层:一个 supervisor Agent**——跟用户聊,判断意图,挑/触发对应 worker 图,顺便帮用户想主题/写草稿。**这才是「既是调度器又是创作助手」的那个 Agent。** LangGraph 原生的 supervisor→subgraph 模式。

上层 Agent 有**两顶帽子,必须用工具边界和 prompt 分段隔开**(混进一个循环必翻车):

- **调度帽**:确定性、工具驱动。工具面 = `list_workflow_types` / `start_run(type, params)` / `get_run_status(runId)` / `resume_run(runId, input)`。绝不让它自由发挥去决定跑哪条线或编参数。
- **创作帽**:开放对话顾问。**直接复用创作侧现成的「创作对话顾问」**([components/canvas/canvas-agent-panel.tsx](../../components/canvas/canvas-agent-panel.tsx) + [lib/agent](../../lib/agent/)),出主意/写草稿/给手艺建议;用户敲定后由它调 `start_run` 把活交给下层。

UI 上可以就一个聊天框(一个入口,两套能力)。

### 2.4 触发 API 是承重墙,Agent 是糖

`start_run / get_status / resume` 这套 API **必须能脱离 Agent 独立用**:

- **cron** 直接调 `start_run(type, params)` —— 自主运行不经过任何聊天。
- **朴素表单**(选类型→填表→跑)也直接调它。
- **调度 Agent** 只是意图模糊时(「我想做个关于X的视频」)或要对话式收集参数时的语法糖。

只要这条 API 稳,Agent 挑得准不准都不影响正确性。**触发绝不能只能走聊天**,否则「无人值守」自相矛盾。

### 2.5 统一的「剪辑文档」契约(worker 写 / Player 预览+人改 / Renderer 导出)

一份 JSON 文档是唯一事实源,三方共用:

```
worker 图  ──写──▶  剪辑文档(EditDoc)  ◀──改── 人工(控制台)
                          │
                    ┌─────┴─────┐
                Player 预览    Renderer 导出
               (浏览器/React)  (服务端/进程外)
```

- 结构(骨架,细节落地时再对齐):有序 `segments[]`,每段 = { 资产引用(OSS 的图/视频/音频)、字幕、时长、转场、可选 BGM }。
- **类型定制体现在「怎么写这份文档」,不体现在文档结构上**——所以右侧控制台永远是一套,不为每种类型特判。这就是创作侧「节点对外契约」的同一个道理。
- **契约的精确 schema 本文先不定死**(用户要求:真实落地时再对齐)。但形状钉住:worker 只管往里追加/更新 segment;Player 读它渲染;人改的是同一份文档;Renderer 读同一份导出。

---

## 3. 运行基建(最硬的地基,优先钉死)

生产形态和创作画布最大的基建差异:创作是**交互式、绑会话**;生产是**无人、长时、定时**。一条营销号管线(爬→多次生图→生视频 ~2min×N→合成)动辄十几分钟,**跑不进 Next 的请求处理器**。

### 3.1 运行状态机

一条运行(`ProductionRun`)的生命周期:

```
queued ──▶ running ──▶ done
            ▲  │  │
            │  │  └──▶ waiting_for_input ──(resume)──▶ running
            │  └──────────────────────────▶ failed
            │
            └──(心跳超时,reconciler 从 checkpoint 重新拉起)──┐
                                                            │
                                     running(但 worker 已死)─┘
```

- `waiting_for_input` = 跑到 `interrupt()` 停下等人;`resume(runId, 人给的输入)` 继续。
- `failed` = 死信态,人事后可来看/重跑。
- 这套状态是**脊梁**:cron、HITL、控制台、checkpointer、Agent 工具全挂在它上面。

**`running` 不能是死胡同(2026-07-31 补)**

初稿的状态机没给「worker 自己死了」留出口——那样记录会永远卡在 `running`,没人收尸。而这**不是小概率事件**:

- 生产型任务本来就长(本文自己说一条营销号管线十几分钟);
- **每次部署都会重启 app 容器**(push main → GitHub Actions → 就地构建 → 换容器),正在跑的 worker 必然被打断。也就是说「运行中途进程消失」是**每次发版都会发生**的常规事件,不是故障。

所以:

- `ProductionRun` 加 `heartbeatAt`,worker 执行期间定期续期(相当于一份租约)。
- 一个 **reconciler**(定时任务)扫「`status=running` 但 `heartbeatAt` 超时」的记录,**靠 checkpointer 从断点重新拉起**,而不是从头重跑。
- 这是上 checkpointer 的**第二个理由**——初稿只写了 `interrupt`/`resume` 那个理由(§3.3)。崩溃恢复同样依赖它,而且是更日常的那个用途。
- 重新拉起要有次数上限,连续失败 N 次转 `failed`,否则一条必崩的运行会被无限复活。
- 配套:部署时应让 worker **先 drain**(停止摘新活、把手上的活跑完或让它停在 checkpoint),而不是直接被 kill。这样重启只丢时间不丢进度。

### 3.2 队列 + worker(为什么不能在 Next route 里跑)

- Next 的 API route 有超时(`maxDuration` 也顶不住整条管线),且请求断了任务就丢。
- 需要:**一个队列 + 后台 worker** 跑长任务,能重试、能并发控制(生视频有并发限制)。
- 架构上:`start_run` 只做「落一条 `queued` 运行记录 + 入队」,立即返回;worker 摘任务、驱动 LangGraph 图、更新状态、推进度。

**选型已定:BullMQ + 独立 worker 容器(2026-07-31)**

初稿写「选型待定,强依赖部署环境」。部署环境现在确定了(自有服务器 + Docker Compose),这题基本没有悬念:

- **队列 = BullMQ**。Redis 已经在 compose 里跑着(目前只被 [lib/auth.ts](../../lib/auth.ts) 的限流用,常驻内存 4 MiB 不到,基本是白养的),`ioredis` 已经是依赖。BullMQ 自带重试、并发上限、延时任务与 **repeatable jobs**——最后一项直接把 §3.4 的 cron 也解决了,**少引一个组件**。
- **worker = compose 里新增一个 service**,复用同一个 app 镜像换 command 即可。部署管线(rsync + 就地构建)一行不用改,新容器跟着一起起。
- **不选 Vercel 系方案**:初稿把 Vercel Cron 列为候选,现在不部署在 Vercel 上,这条候选作废。

**关键约束:Redis 不是事实源。** `ProductionRun` 那行记录才是真相,队列只承担「有活干」的通知。这样 Redis 掉数据(它的持久化配置本来就是按限流场景来的)不会丢运行——扫一遍 `status=queued` 重新入队即可。这条同时也是 §3.1 那个 reconciler 的另一半职责:**队列里没有、DB 里却是 `queued`/心跳超时的 `running`,都由它兜回来**。

### 3.3 checkpointer + resume

  - 创作侧脚本节点现在**还没上** checkpointer(stage 边界的人工介入靠 UI 兜);**生产侧必须上**——否则十几分钟的任务中途挂了要整条重来,且 `interrupt`/`resume` 依赖它保存断点。
  - checkpointer 存储倾向用 Postgres(复用现有 Prisma/DB),与 `ProductionRun` 记录关联。
  - **它有两个用途,初稿只写了一个(2026-07-31 补)**:除了这里说的 `interrupt`/`resume`(人主动停),还有 §3.1 的**崩溃恢复**(进程被动死)。后者其实更日常——每次部署换容器都会发生。两者共用同一份断点,但拉起路径不同:`resume` 由人带着输入触发,崩溃恢复由 reconciler 无输入触发。
  - ⚠️ 两种拉起都是**新的执行、可能是另一个进程**,所以 AI 凭证不能被 checkpoint 进去,每次都要重新解析——见 §3.6。
- 你刚删掉的旧 DAG 有过 `/api/runs/[id]/resume` 的续跑接口——**代码删了,但「运行能停在等待态、之后被 resume」这个模式**正是这里要复刻的。

### 3.4 触发层:三入口,同一 API

```
cron(定时)  ─┐
表单(选类型填参)─┼─▶  start_run(type, params)  ─▶  入队  ─▶  worker
调度 Agent    ─┘
```

**cron 选型已定(2026-07-31):用 BullMQ 的 repeatable jobs**,即上面三个候选里的「队列自带」。理由是不引新组件:队列已经要有,定时能力顺带就有了,且定时任务与普通任务共用同一套重试/并发/可观测。Vercel Cron 因不部署在 Vercel 上作废;自建 scheduler 没有必要。

「哪些定时实例存在、各自的参数」仍然待定存哪(DB 表 or 代码),见 §12。

### 3.5 自主失败处理(无人兜底是软肋)

有人在时模型拒答/爬到脏数据/时长不对,人能当场救;无人值守下会**静默产垃圾或卡死**。每张自主图必须自带:

- **重试**(网络/超时,创作侧已有重试信号 `data-agent-status`,可参考);
- **降级替代**(某段生不出来→跳过/换素材,而不是整条挂);
- **死信 `failed` 态** + 失败原因落库,人事后来看。
- 具体的雷:**Seedance 版权视觉过滤**(见记忆 `seedance-copyright-filter`)——自主流水线没法跟过滤器谈判,设计图时要预判这类硬失败。

⚠️ **诚实提醒**:「上网爬信息→自动做视频」这条,产出天然是「能看的填充级」,别期望摸到创作画布的高级质感。但这与「生产=效率优先、走量不走质」一致——清楚这条路的定位即可。

### 3.6 无人值守怎么拿到 AI 凭证(2026-07-31 新增)

**初稿漏了这条,而它是 §2.4「cron 直接调 start_run」那条主线的硬前置。**

现状:AI 供应商密钥按组织存在 DB 里(加密),所有调 AI 的路由必须用 [lib/credentials/route.ts](../../lib/credentials/route.ts) 的 `withProjectAi` 包一层。但这个包装器是**焊死在 HTTP 请求路径上**的:

```
withProjectAi(handler)
  → 需要 NextRequest
  → requireProjectAccess(request, projectId)  从请求里读 session
  → 用 gate.project.organizationId 取密钥
  → runWithAiCredentials(...) 把 handler 整个包进 AsyncLocalStorage
```

cron 触发的运行**没有 request、没有 session、没有用户**——`withProjectAi` 在 worker 里根本用不上。

**所以必须设计一条 worker 侧的凭证入口**:

- 解析链路改为 `ProductionRun.projectId → project.organizationId → resolveAiCredentials(orgId)`,不经过 session。权限在 `start_run` 那一刻就已经校验过了(表单/Agent 入口有 session;cron 入口的授权来自「谁创建了这个定时配置」),worker 只是执行既有授权,**不重新鉴权**。
- **凭证作用域必须包住整张图的执行**,和路由侧同理。CLAUDE.md 里那两个用血换来的教训在 worker 里一字不改地成立:
  - 必须是**包装器**(把整个图的执行放进 `runWithAiCredentials`),不能是「先调个守卫函数 `enterWith` 一下」——`AsyncLocalStorage.enterWith` 在被 await 的辅助函数里调用时,调用方 resume 后 store 就丢了;
  - 凭证要在**构造模型/客户端时**取走,别等发请求时再取。
- ⚠️ **`interrupt`/`resume` 与 checkpointer 跨越了进程边界**:一条运行停在 `waiting_for_input` 几小时后被 resume,是**另一次**执行(可能是另一个 worker 进程)。凭证不能被 checkpoint 进去(那等于把密钥明文写进 DB 的 checkpoint 里),**每次拉起都要重新解析一遍**。同理 §3.1 的崩溃恢复。

**还没答的策略问题**(归入 §3.5 自主失败处理的范畴):密钥被用户改了/撤了/额度耗尽时,一条已经跑了十分钟的无人任务怎么办?倾向:归为**可重试的硬失败**——转 `failed` 并在 `error` 里写明是凭证问题(而不是当成模型错误无脑重试烧掉剩余额度),人补好密钥后从 checkpoint 续跑。

### 3.7 部署环境的资源天花板(2026-07-31 新增)

**初稿完全没有资源视角。** 部署落地后这台机器的实际规格是硬约束,而且它会**先于 AI 供应商的并发限制**撞墙:

| | 实测(2026-07-31) |
|---|---|
| CPU / 内存 | **4 vCPU / 3.6 GB** |
| 磁盘 | 40 G,已用 64%,**剩 14 G** |
| Docker 占用 | 镜像 15.9 G + 构建缓存 13.1 G |
| app 镜像 | **4.27 G**(含无头 Chrome) |

由此反推出三条设计限制,做 §10 第 2 步(Player 主轴)之前就要认:

- **渲染并发 = 1。** §3.2 提到的「并发控制」说的是 AI 供应商的限制,但 Remotion 渲染要拉起无头 Chrome,吃 CPU 也吃内存,在 3.6 G 的机器上**真正先撞墙的是这台机器**。worker 的渲染队列并发必须锁死为 1,且与 AI 调用的并发分开配置(两者瓶颈不同:一个是本机资源,一个是供应商配额)。
- **部署与渲染会撞车。** README 里「构建期间占服务器 CPU/内存、几分钟不可用——已确认可接受」这个结论,是在**没有常驻 worker 在渲染视频**的前提下做出的;加了 worker 之后同时发生就有 OOM 风险。对策见 §3.1 的 drain。
- **磁盘会先于内存爆。** 渲染的中间文件与成片在传 OSS 之前都落本地,而现在只剩 14 G、构建缓存还占着 13 G。已经收紧过一轮镜像留存策略(标签 5→2、缓存按大小封顶),**加视频渲染后要再评估一次**,并且 worker 必须保证临时文件用完即删(失败路径也要删)。

不是说要换机器——是这些数字应当写进 spec,否则会在实现阶段毫无防备地撞上。若后续确实不够用,优先考虑把**渲染**单独挪走(它是唯一的重资源环节),而不是整体扩容。

---

## 4. Agent 层契约

- **调度工具集**(确定性,给上层 Agent + 也是运行基建对外的 API):
  - `list_workflow_types()` → 已注册的类型 + 各自的入参 schema。
  - `start_run(type, params)` → 落 `queued` 运行 + 入队,返回 `runId`。
  - `get_run_status(runId)` → 状态机当前态 + 进度 + (若 `waiting_for_input`)在等什么。
  - `resume_run(runId, input)` → 从断点继续。
- **创作帽**:复用 [lib/agent](../../lib/agent/) 的顾问人设与 «/» 技巧引用,不重造。
- 两帽在同一个 system prompt 里**分段**、工具集**分开**;创作帽产出草稿 → 敲定 → 调 `start_run`。

---

## 5. Remotion:Player vs Renderer 分工

搞错这个分工整个架构会拧巴:

| | **@remotion/player** | **@remotion/renderer** |
|---|---|---|
| 跑在哪 | 浏览器(React 组件) | 服务端,**进程外** |
| 干什么 | 控制台的**实时预览 + 拖拽 + 人工编辑** | **最终导出** mp4 |
| 依赖状态 | 现在 deps **还没有**,要加 `@remotion/player` | 已就绪:[lib/video/render.ts](../../lib/video/render.ts) + [remotion/](../../remotion/),spawn 子进程 |
| 打包 | 客户端安全 | 必须留在 Next 打包图外(`serverExternalPackages`;`__dirname` 坑,见记忆 `remotion-render-out-of-process`) |

- 「逐渐成片」= worker 不断往剪辑文档追加/更新 segment → Player 把文档当 props 实时重渲。
- 「人工可改」= 人改剪辑文档(换镜头/改字幕/调时长/换音轨)→ Player 立刻反映。
- 「导出」= 点导出才跑现成的 renderer,读同一份文档出 mp4。
- ⚠️ **renderer 是整条管线唯一的重资源环节**(无头 Chrome),在当前这台 4C/3.6G 的机器上并发必须锁死为 1,临时文件也要用完即删——见 §3.7。

---

## 6. 页面(两个视图)

「左聊天 / 右控制台」(参考 v0.app)是**运行详情页**,不是全部。生产形态是两个视图:

- **运行看板(dashboard)**:一堆运行、状态、cron 触发的、点进去看成片。**给全自主用**(它们 headless 跑,根本没聊天)。
- **运行详情 / 控制台**:左 = 调度/顾问 Agent 聊天(给主题、微调);右 = Remotion Player 逐渐成片 + 基础人工编辑 + `resume/approve` 按钮。**给人给种子 / 人在环用**。

**控制台先做最基础**(用户要求):早期就是「运行监视器 + 最终预览 + 一个 resume/approve 按钮」,迷你剪辑器(换资产/改字幕/排序/调时长/换音轨这些**改数据**的操作)可以第二步再加;逐帧裁剪/关键帧动画/特效那种完整 NLE **不做**。

---

## 7. 共享骨架 vs 每类型插件(扩展性)

「每种类型定制开发」早期(2~3 种)没问题,但要有薄框架托底,否则第 6 种就失控:

- **共享(写一次)**:剪辑文档契约 + 运行基建(状态机/队列/checkpointer/resume) + Player 控制台 UI + 导出管线 + 调度工具集。
- **每类型只写**:① 一张 LangGraph 图(它的 state/节点/工具/interrupt 位置);② 一份「入参表单」声明(给 `list_workflow_types` 和表单用)。

新类型 = 加一张图 + 一份表单声明,控制台/导出/基建都不动。和创作侧「节点一个一个加」同一个哲学。

---

## 8. 数据模型草图(Prisma,落地时细化)

```prisma
// 生产运行:一条 durable 的工作流执行记录(无 UI 挂着也能跑/查/续)
model ProductionRun {
  id           String    // cuid
  projectId    String    // 归属项目
  organizationId String  // 冗余一份(2026-07-31 加):worker 侧解析 AI 凭证要用,见 §3.6。
                         // 能从 project 绕一层拿到,但那是后台任务每次都要走的热路径,直接存更省事。
  type         String    // 工作流类型(marketing / voiceover / story …),对应代码里注册的图
  status       String    // queued | running | waiting_for_input | done | failed
  trigger      String    // cron | form | agent(谁触发的)
  params       Json      // 入参(类型自己的 schema)
  editDoc      Json?     // 统一剪辑文档(worker 写、人改、Player/Renderer 读)
  editDocVersion Int?    // 剪辑文档的 schema 版本(2026-07-31 加,理由见下)
  waitingFor   Json?     // status=waiting_for_input 时,在等什么(interrupt 的诉求)
  progress     Int       // 进度
  heartbeatAt  DateTime? // 2026-07-31 加:worker 执行期间续期的租约。reconciler 靠它发现
                         // 「status=running 但进程已死」的记录并从 checkpoint 拉起,见 §3.1。
  attempts     Int       // 已被拉起的次数,超上限转 failed,避免必崩的运行被无限复活
  error        String?   // failed 时的原因
  outputUrl    String?   // 导出成片的 OSS URL
  createdById  String?   // cron 触发时可空
  startedAt    DateTime?
  finishedAt   DateTime?
  // …时间戳

  // 索引(2026-07-31 加):这两条都是高频热路径,不能靠全表扫。
  @@index([status, heartbeatAt])  // worker 摘活 + reconciler 扫僵尸运行
  @@index([projectId, status])    // 运行看板(§6)按项目筛状态
}
// LangGraph checkpointer 的存储:倾向 Postgres,单独表或用其官方 Postgres saver,与 ProductionRun 关联。
// 「工作流类型」= 代码里的注册表(一张图 + 一份入参 schema),不必进 DB(和模型注册表同理)。
```

- 素材复用现有 `Asset`(唯一共享层)。剪辑文档里的资产引用指向 `Asset` / OSS URL。
- cron 定时任务的配置存哪(DB 表 or 代码)待定。
- **`editDocVersion` 从第一天就要有(2026-07-31)**:§2.5 有意不定死剪辑文档的精确 schema、§12 把「版本演进策略」列为待定,这都对——但**版本号这个字段本身现在加是零成本,以后加要迁移所有历史记录**。`ProductionRun` 是持久化的运行记录,会活得比 schema 久:半年后改文档结构时,手里必须能分辨某条老记录是按哪版写的,否则 Player 和 Renderer 只能靠猜。

---

## 9. 技术选型 + 注意

> **2026-07-31 更新**:下面「队列 / worker」「cron」两条初稿标着待定、理由是「强依赖最终部署环境」。
> 部署环境已确定(自有服务器 + Docker Compose + GitHub Actions 就地构建),故收敛为结论。

- **编排**:LangGraph.js(已在仓库,创作侧脚本节点在用)。生产侧要用满它的 **checkpointer + interrupt**。
- **合成/渲染**:Remotion。**新增 `@remotion/player`** 做浏览器预览(**目前依赖里还没有**);renderer 已进程外就绪。
- **队列 / worker**:**BullMQ + compose 里新增一个 worker service**(复用 app 镜像换 command)。Redis 已在 compose 里、`ioredis` 已是依赖,BullMQ 自带重试 / 并发上限 / 延时与 repeatable jobs。详见 §3.2,其中「Redis 不是事实源」是配套的硬约束。
  - 初稿候选 (b) 托管队列作废(不在云托管环境);(a) 数据库轮询仍是可行的降级方案,但 BullMQ 白得的重试与并发控制值这个依赖。
- **cron**:**BullMQ repeatable jobs**(即初稿候选里的「队列自带延时」)。Vercel Cron 作废——不部署在 Vercel 上。详见 §3.4。
- **checkpointer 存储**:Postgres。倾向官方 `@langchain/langgraph-checkpoint-postgres`(**单独的包,目前未安装**),而非自建表——见 §12 仍未定的部分。
- **AI 供应商**:Evolink,复用 [lib/ai](../../lib/ai/) 与模型注册表(不 hardcode provider id)。**worker 侧的凭证解析不能走 `withProjectAi`,见 §3.6。**
- ⚠️ **打包/进程**:LangGraph 偏 Node,长任务不该跑在 Next 请求路径里——本就要独立 worker 进程,顺带绕开 Turbopack 打包坑(参照 Remotion 的教训)。

---

## 10. 分阶段路线(先打通主轴,再铺类型)

技术风险从高到低,**先验证最不确定的**——这里最不确定的是**运行基建 + Player 主轴**,不是 LangGraph(创作侧已证明能用)。

1. **运行基建骨架**(最高优先):`ProductionRun` 表 + 状态机 + `start_run/get_status/resume` API + 一个后台 worker(compose 新 service)+ BullMQ + checkpointer。先用一张**最傻的假图**(两三步 sleep/占位)跑通 queued→running→done 和一次 `interrupt`→`waiting_for_input`→`resume`。
   **这一步就要一并验完(2026-07-31 补)**,它们都属于「地基」,补在后面代价大得多:
   - **崩溃恢复**——假图跑到一半直接 `docker compose restart worker`,看 reconciler 能否靠心跳发现并从 checkpoint 拉起(§3.1);
   - **worker 侧的凭证解析**——哪怕假图只调一次最便宜的模型,也要验证「无 session 的后台任务能拿到组织的 key」这条链路通(§3.6)。这条不通,后面所有真类型都是空中楼阁。
2. **Player 主轴**:加 `@remotion/player`;定一版**最小剪辑文档**;worker 往里写几段 → 右侧实时预览 → 点导出走现成 renderer 出 mp4。
3. **第一个真类型 = 配音视频**(可控、无 web 依赖):一张 LangGraph 图产出剪辑文档(几段图/视频 + TTS 配音 + 字幕),控制台允许改字幕/换音轨,导出成片。**主轴通了。**
4. **调度 + 顾问 Agent 层**:复用创作顾问 + 加调度工具集;一个聊天框两顶帽子。
5. **自主 + cron**:上营销号类型(带 web 搜索工具、零输入、cron 触发),补齐自主失败处理(重试/降级/死信)。
6. **运行看板** + 更多类型(故事视频等,复制骨架换图)。

---

## 11. 明确推迟(不在首版)

- 剪辑文档的**精确 schema**(落地到第 2 步再对齐)。
- 迷你剪辑器超出「换资产/改字幕/排序/调时长/换音轨」的部分;完整 NLE **永不做**。
- 具体各类型图的内部设计(做到那个类型时再写)。
- 运行期 Agent 动态组装工作流(**明确不做**)。

---

## 12. 开放问题(待定)

> **2026-07-31**:第一条已关闭(部署环境确定 → §3.2 / §3.4 / §9)。下面是仍然开着的,外加修订时新发现的几条。

- ~~队列 / worker / cron 的具体选型~~ —— **已定**:BullMQ + 独立 worker 容器 + repeatable jobs。
- checkpointer 存储:LangGraph 官方 Postgres saver vs 自建表。(倾向前者;要先确认它与现有 Prisma 迁移流程怎么共存——官方 saver 自己建表,和 `prisma migrate deploy` 的关系需要试过才知道。)
- 剪辑文档的精确 schema 与版本演进策略。(**但 `editDocVersion` 字段第一天就加**,见 §8。)
- cron 定时配置存哪、如何管理(每个自主类型可能有多个定时实例)。
- 运行看板与创作画布在导航/入口上如何并置(项目 `kind` 区分?同一入口选形态?)。
- web 搜索/抓取工具的选型与合规边界(营销号自主类型的前置依赖)。
- **worker 的 drain 怎么接进部署流程**(§3.1):`docker/deploy.sh` 换容器前要给 worker 一个停止摘活、跑完手上活的窗口,超时才强杀。需要定一个宽限期,并想清楚它与 CI 里那个 35 分钟轮询上限的关系。
- **凭证失效的处置策略**(§3.6):密钥被改/撤/额度耗尽时,倾向转 `failed` 并标明原因、人补好后从 checkpoint 续跑,但「续跑」的入口是复用 `resume_run` 还是单独一条,没定。
- **配额与计费归属**(修订时发现):cron 触发的运行 `createdById` 为空,那它烧掉的额度算谁的?现在计费还是 mock,可以先不解决,但设计运行记录时要留出归属字段的位置——它属于组织,不属于某个人。
