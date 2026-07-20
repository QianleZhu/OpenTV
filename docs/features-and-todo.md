# Inspira · 功能梳理与 TODO

> 本文记录**当前代码里实际有什么**,以及**接下来要做什么**。
> 产品「为什么这样设计」见 [../doc/product.md](../doc/product.md);本文只谈现状与待办。
> 最后更新:2026-07-14

---

## 现状一句话

当前项目是一个**逐步后端化的高保真产品原型**:

- ✅ 所有**页面、布局、交互、流程**都已经搭出来,能点、能看、能走通整条产品动线。
- ✅ 登录/注册、服务端会话、个人资料、密码安全、邮件 OTP、Redis 限流和 OSS 头像已接入真实后端。
- ✅ **项目数据已真实化**:workspace 列表/新建、项目概览(身份+统计)走 PostgreSQL;内容引擎 5 张表已落库。
- ✅ **制作层(工作流)已端到端打通**:自研 DAG 引擎 + ComfyUI 式节点系统(`lib/workflow/`)+ 真实 AI(Evolink,`lib/ai/`)+ React Flow 画布(搭建/运行/观测);一个项目多工作流、逐节点选模型、提示词注入、结构化(JSON schema)输出、SSE 实时进度。
- ⚠️ **策划层(chat Agent)、知识库、MCP、assets/team、市场、计费**仍读取 `lib/*-data.ts` 的 mock;工作流里 `compose`(剪辑合成)/`publish`(发布)两节点仍为桩。

---

## 产品核心模型（2026-06-28 厘清）

> 这一节是接下来所有后端开发的**地基**。它回答一个核心问题：
> 面对差异极大的 AI 视频创作者（长篇连续漫剧 vs 单条抖音科普），如何用**同一套系统**兼容？
> 结论：**差异是数据，不是代码。同一个 Agent + 同一套引擎，加载不同的上下文与图。**

### Project = 一个社交媒体账号

一个 `project` 对应一个**垂直领域账号**（如「漫剧」「知识科普」）。账号自身沉淀：
知识库、MCP 工具、Skills、编排风格、记忆。同一账号可以有**多条不同风格的交付管线**
（workflow），但所有产物最终都指向这个账号的内容定位。

### Agent 由「上下文包」驱动，而非单一来源

不为每个创作者写不同的 Agent；**同一个 Agent 加载不同上下文**即可差异化：

| 上下文 | 回答的问题 | 来源 |
|---|---|---|
| 知识库 | 「什么是真的」 | 史实、人物、资料（RAG） |
| Skills | 「怎么做得好」 | 找钩子、设计呼应、规划弧线 |
| 节点目录 | 「能造出什么」 | 可用的工作流节点（见下） |
| 项目配置 | 「这个账号是谁」 | 领域、风格、约束 |
| 记忆 | 「已经做过什么」 | 前几集灵感卡、已建工作流 |

### 灵感卡（Inspiration）：内容的最小单元，连续性是数据属性

Agent 对话产出**灵感卡**（软输入：主题／角度／角色／钩子）。
- **强连续**（长漫剧）= 灵感卡之间通过 `hookIn/hookOut` 互相引用，Agent 把前几集载入记忆。
- **弱连续**（单条抖音）= `episodeNumber=null`、无钩子的孤立灵感卡。

**同一套机器，不同的数据填充。** 连续与否不是两套系统，只是字段是否为空。

### 两条主动线

```
[聊天创作] 用户 + Agent 对话（调知识库/MCP/素材） → 批量产出灵感卡
                                                      ↓ 满意后「固化为工作流」
[批量生产] 选工作流 → 与 Agent 对话为它生成输入 → 工作流执行 → 产出视频 → 发布
```

- **固化为工作流**：Agent 回看自己刚才用过哪些节点，**精确**映射成一张工作流图；
  用户可用**自然语言**或**手动**再编辑。
- **多对一 / 多风格**：Agent 可批量规划 N 张灵感卡；用户选若干张进执行队列；
  同一张灵感卡可被**多个不同风格的工作流**分别消费，产出不同版本（内容与交付风格解耦）。

### Workflow = 端口类型校验的图（ComfyUI 范式）

工作流落地保证「模板可复用、过程可观测、逻辑稳定」。它是一张**有类型约束的有向图**：

- **端口类型**（在边上流动的数据）：`text` · `image` · `audio` · `video` · `structured(json)`
- **连接规则**：上游输出类型必须匹配下游输入类型（如 `image → image`），否则不可连。
- 这套**类型系统就是 Agent 与引擎之间的桥** —— Agent 不是瞎拼，而是做类型匹配的图推理；
  引擎按同一份类型契约执行。

**节点目录（Node Catalog）三类：**

| 类别 | 节点举例 | 输入 → 输出 | 作用 |
|---|---|---|---|
| 结构节点 | 灵感入口 / 发布 | —→structured ／ video→— | 图的起点与终点 |
| 功能节点（固定库） | 文案 / 生图 / 生视频 / 配音 / 滤镜 / 剪辑合成 | text/image/audio/video 间转换 | 稳定、可观测的标准能力 |
| 扩展节点（逃生口） | **Interface**（调外部 API）／ **Agent**（配提示词/温度/MCP） | config／灵活端口 | 在固定库之上保留无限扩展性 |

设计哲学：**固定库保稳定，Interface + Agent 两个节点保扩展** —— 在规则下最大化定制，
不另造插件体系。

### 创作(智能) vs 生产(执行) 必须分离 —— 核心架构决策(2026-07-20)

> 完整推演见 [specs/2026-07-20-authoring-vs-production-split.md](specs/2026-07-20-authoring-vs-production-split.md);此处只记结论。也见根 `CLAUDE.md` 同名章节。

高质量制片下,**智能全在前面(创作 + 人工审查),工作流是个"哑执行器"**:

- **Agent = 设计时大脑(创作)**:创意 → 逐镜详细提示词 + 选参考素材,产物**写进内容库(可编辑字段)**,不直接喂生成。
- **人工审查关卡(必需)**:在内容库里逐条审/调提示词与参考素材。现阶段没有提示词沉淀,做精品**必须**人工审。
- **Workflow = 运行时哑执行器(生产)**:确定性消费定稿内容——解析字段 → 把(参考图 + 参考音 + 定稿提示词 + 时长)传给 Seedance/TTS → compose。**生产图里不含 Agent 节点。**

为什么:把 Agent 塞进生产 DAG(运行时现编提示词)是两头不讨好——丢了工作流的确定性/可审,又背上 Agent 的不确定,还没法在烧钱生成前 review。拆开才有:可审、可复现、可单镜重跑。

推论:
- **内容库 = 单一事实源**(定稿分镜脚本);详细提示词是可编辑字段,不是 Agent 节点的运行时输出。
- **参考素材也要定稿**(英雄图/角色定妆/音乐):经独立"定妆"步骤 生成 → 审 → 存成资产(或用真实产品照/授权音乐),再被生产工作流引用。一致性靠它,不能每跑一次赌一次。
- **哑工作流"简单但不平凡"**:仍要编排三件确定性的事——参考素材 plumbing(一致性/`@图片N`)、扇出 + 依赖(共享英雄图 → N 镜并行 → 聚合)、compose 收尾(拼接 + 字幕 + 三层混音 + BGM,Remotion)。价值 = **编排 + 保证**(确定/可复现/可局部重跑/可观测),不是智能。
- **哑的确定性工作流可复用** = 稳定、测过的"产线模板";每条片子的活 = 写内容,不重搭图。这才是工作流"蓝图"该有的样子(旧的 promo_shots/comic_episode 是 test-only,正因为把 Agent 节点焊进了产线)。
- **要求越高 → 越需要工作流,而不是越少**。"让 Agent 全包"是拿控制换灵活,适合快速/探索,不适合精品制片。Agent + 条件逻辑只在**规模化自动量产**(用数量换质量)时才重新进 DAG——那是另一个产品。

终态:内容库存 `{定稿提示词, 参考资产引用, 时长, 字幕}`/组;生产工作流 = `content_input → resolve_refs → generate_video_reference → tts → compose`,**零 agent 节点**;真正的"工作流内暂停等人工批准再继续"是后置的 LangGraph `interrupt` 能力,现在**用内容库当审查关卡**。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 框架 | Next.js 16(App Router,Turbopack) |
| 语言 | TypeScript、React 19 |
| 样式 | Tailwind CSS v4 + shadcn / Base UI(`components/ui`) |
| 动效 | Motion(`motion/react`)、GSAP |
| 3D | three.js + @react-three/fiber + drei(落地页灵感画廊) |
| 图标 | lucide-react |
| 图表 | recharts(用量统计) |
| 数据与认证 | PostgreSQL + Prisma、Better Auth、Redis、Resend、阿里云 OSS |
| 包管理 | **npm**(只用 npm,不要混用 pnpm) |

启动方式见根目录 `CLAUDE.md` 或:`npm install` → `npm run dev` → http://localhost:3000

---

## 站点地图(路由)

```
/                          落地页(对外宣传)
/login  /register          真实登录 / 注册 / 邮箱 OTP

(app) —— 登录后的应用外壳(共享侧边栏)
  /workspace               工作台:所有「内容线 / 项目」总览
  /market                  市场:发现并 fork 别人的创作
  /market/[id]             市场条目详情(含 fork 血缘)
  /billing                 积分与账单:用量统计 + 充值
  /account                 个人资料
  /settings                设置

projects/[id] —— 单个项目工作区(共享项目导航)
  /projects/[id]           项目概览
  /projects/[id]/chat      与策划 Agent 对话(= 策划层)
  /projects/[id]/knowledge 知识库(史实/资料,供 Agent 查)
  /projects/[id]/workflow  制作工作流画布(= 制作层)
  /projects/[id]/assets    资产:脚本/图片/音频/成片(= 灵感库产物)
  /projects/[id]/mcp       MCP 工具连接
  /projects/[id]/team      团队成员与权限
```

---

## 功能清单(现状 × 对应产品概念)

> 完成度:🟢 UI 完整 · 🟡 部分 · ⚪ 占位。数据除非注明,均为 `lib/*.ts` 的 mock。

### 1. 落地页 `/` — 🟡
- Hero、3D 灵感画廊(拖拽翻看角色卡)、流程介绍、作品展示、CTA。
- ⚠️ **设计方向尚未定稿**——这块还在反复试,见下方 TODO「落地页」。

### 2. 登录 / 注册 — 🟢
- Better Auth 邮箱密码、邮箱 OTP、Google/GitHub 可选登录，服务端会话与受保护路由已接通。
- Redis 同时执行 IP 与邮箱级限流；注册后自动创建个人组织和 owner 成员。

### 3. 工作台 `/workspace` — 🟢
- 列出所有「内容线」(三国、Google 工程师、毕业生玩转 AI、深海未解之谜…),含状态(active/draft/paused)、集数、草稿数、风格标签。
- 新建项目对话框(`create-project-dialog`)、克隆对话框(`clone-dialog`)。
- 数据:`lib/app-data.ts` → `PROJECTS`。

### 4. 项目工作区 `projects/[id]/*` —— 产品核心,对应两层架构

| 子页 | 完成度 | 内容 | 对应 product.md |
|---|---|---|---|
| `chat` | 🟢 | 与策划 Agent 对话;消息含**思考步骤**(回顾讲过谁、核对史实、找钩子)与**产出的灵感卡**(集号/角色/角度);可「送进工作流」 | **策划层**(有记忆、留钩子) |
| `knowledge` | 🟢 | 知识库文档列表,状态(ready/processing/failed)、范围(shared/private) | 策划层的工具/知识库 |
| `workflow` | 🟢 **已真实化** | ComfyUI 式画布:类型化端口连线、节点选择器、配置抽屉、自动保存、撤销/重做;**一个项目多工作流**(右上角切换,`?w=` 在 URL);手动点击运行 → DAG 引擎执行 → SSE 实时进度 + 节点着色 + Agent 循环活动时间线;运行历史。数据走 PostgreSQL(`workflow_definition`/`workflow_run`/`run_step`) | **制作层**(确定性流水线;按核心架构决策,生产图应为"哑执行器",Agent 移到创作层) |
| `assets` | 🟢 | 资产库:脚本/图片/音频/成片 | 灵感库的产物 |
| `mcp` | 🟢 | MCP 工具连接,状态(connected/disconnected/error) | 工具层 |
| `team` | 🟢 | 成员与权限(owner/admin/editor/viewer) | 协作 |

- 数据:`workflow` 走 PostgreSQL(引擎 + 图 + 运行);其余子页仍读 `lib/project-data.ts`。

### 5. 市场 `/market` — 🟢
- 五个可发布维度:内容线 / 风格预设 / 知识库 / MCP 工具 / 工作流模板。
- GitHub 式 **star / fork**,带 **fork 血缘**(forkedFrom)。
- 数据:`lib/market-data.ts`。对应理念「灵感是资产,可复用」。

### 6. 积分与账单 `/billing` `/account` `/settings` — 🟡
- 个人资料、头像和密码安全为真实后端流程；用量统计、充值套餐、交易流水与设置仍为 mock。
- 数据:`lib/app-data.ts`(`CREDIT_ACCOUNT`、`RECHARGE_PACKAGES`、`MODELS`、`DAILY_USAGE`、`TRANSACTIONS`)。

---

## TODO

> 优先级:**P0** 让它「真」起来的基建 → **P1** 两层核心能力 → **P2** 周边 → **P3** 打磨。
> 与 product.md「后续要构建的模块」对应。

### P0 · 基础设施(从 mock 走向真实)
- [x] 项目数据迁移到 PostgreSQL(workspace 列表/新建/概览);市场和计费仍为 mock
- [x] 真实鉴权与会话，打通登录、注册、个人资料和密码安全
- [ ] 前端数据层:请求/缓存/状态管理(替换直接 import mock)
- [x] **核心数据 schema 落库**(见上「产品核心模型」及 docs/specs/2026-06-29-content-engine-design.md):
  - `Inspiration`(灵感卡)、`WorkflowDefinition`(graph JSON)、`WorkflowRun`(快照+参数)、`RunStep`(逐节点状态)、`Asset`(资产库)五表已迁移
  - 节点目录 + 端口类型:`lib/workflow/node-catalog.ts`(代码注册表);图校验:`lib/workflow/graph.ts`

### P1 · 策划层(Agent 范式)
- [ ] 策划 Agent 真实接入(对话 → 产出灵感卡 → 落库),由「上下文包」驱动(知识库/Skills/节点目录/配置/记忆)
- [ ] Agent **记忆与跨集承诺**(记得讲过谁、上集留了什么钩子)
- [ ] 知识库真实化:文档上传、向量化、RAG 检索(史实/人物核验)
- [ ] 可复用 skills(找钩子、设计呼应、规划多集弧线)
- [ ] MCP 工具真实连接
- [ ] **聊天 → 工作流固化**:Agent 回看对话用过的节点,按端口类型自动连成工作流图(可自然语言/手动再编辑)

### P1 · 制作层(工作流范式)—— 已端到端打通
- [x] **工作流引擎**(自研 DAG 调度器,不用 LangGraph——留给后续 Agent 层):
      波次推进、扇出并行、失败级联、断点续跑、取消、环检测;进程内执行 + SSE 实时进度;
      画布运行观测(节点状态/运行结果/编辑锁定);**已接真实节点执行**(不再是桩)
- [x] **节点系统(ComfyUI 范式)**:`lib/workflow/node-spec.ts` 规范——一个节点 = 声明 + `execute` 一体,
      在 `nodes/registry.ts` 登记;结构 + 功能 + 扩展(Interface/Agent)三类共 12 节点;
      结构化输出端口声明字段 schema(静态或配置驱动),下游据此感知
- [x] 端口类型系统:`text/image/audio/video/structured`,连线实时校验类型匹配 + 扇入=1(扇出无限);
      端口条件显隐(`showWhen`,如 Agent 结构化/文本输出二选一)
- [x] **工作流画布真实化**(ComfyUI 式):React Flow 编辑器、类型化端口连线、节点选择器、
      配置抽屉、自动保存(PUT + validateGraph 兜底)、撤销/重做;**一个项目多工作流**(切换器,`?w=` 在 URL);
      运行历史;Agent 循环活动时间线
- [x] **产物转存 OSS**(模板收口,只碰媒体端口);产物公开可读(资产库真实化后改私有+签名)
- [x] 可替换 **adapter 层**:`AiGateway` 能力接口(`lib/ai/gateway.ts`),执行器只依赖接口;
      Evolink 客户端为第一个实现;**模型注册表**(`lib/ai/model-registry.ts`)维护规范 ID→供应商 ID,节点级选模型
- [x] **Agent 节点**(Vercel AI SDK):挂载工具的代理循环、JSON schema 结构化输出、
      提示词模板注入(`{{input.字段}}`/`{{topic}}`)、循环活动实时上报
- [~] 各功能节点真实实现:**文案 / 生图 / 生视频 / 配音 / Agent / Interface / 字段提取 / 过滤已接真**;
      `compose`(剪辑合成,需 ffmpeg)与 `publish`(发布)仍为桩
- [ ] 单节点重跑 UI(引擎已支持断点续跑)、知识库工具挂载(待知识库真实化)、MCP 工具经 AI SDK 接入
- [ ] 制作页:从灵感库选集、调整顺序、触发制作(画布与引擎已就绪,待策划层灵感卡真实化)

### P2 · 周边
- [ ] 市场真实化:发布 / star / fork / 血缘
- [ ] 账单接真实支付与计量
- [ ] 团队协作:邀请、真实权限校验
- [ ] 主题、风格、平台、角色音色等配置中心
- [ ] **公开创作者主页** `/u/[handle]`:展示昵称、头像、简介、公开项目/作品;handle 由注册名自动生成（英文名空格转 `_`），个人资料页开放修改（改后旧路径失效，限频一次）

### P3 · 打磨
- [ ] **落地页设计定稿**(方向尚未确定,需要先想清楚再做)
- [ ] 响应式与移动端适配核查
- [ ] 可访问性(a11y)、SEO、性能(3D 画廊懒加载已做)
- [ ] 错误态 / 空态 / 加载态统一

---

## 已知约定与坑(改代码前必看)

1. **中文字体不要走 `next/font/google`**。Turbopack 解析不了 CJK 字体的 `src`,且依赖外网,会导致 `dev`/`build` 崩溃。CJK 由 `app/globals.css` 的系统字体栈兜底(宋体/黑体),Latin 才用 Fraunces / Geist。详见 `CLAUDE.md`。
2. **只用 npm**,不要混用 pnpm(锁文件只保留 `package-lock.json`)。
3. **工作流(制作层)已真实化,走 PostgreSQL**;其余业务数据(市场、计费、chat/knowledge/assets 等子页)仍是 `lib/*-data.ts` 的 mock。
4. **新增工作流节点**:在 `lib/workflow/nodes/` 建一个文件导出 `WorkflowNodeDefinition`(声明 + `execute` 一体),在 `nodes/registry.ts` 登记;结构化输出端口要声明字段 schema。规范见 `lib/workflow/node-spec.ts`。
5. **别把重依赖打进客户端包**:`node-catalog.ts` 被画布组件引用;节点里的 `ai` SDK、工具实现要在 `execute()` 内**惰性 import**,不要放模块顶层(`import type` 除外)。
6. **工作流图是数据库里的运行时数据**,不进 git;改图的 JSON 不需要 Prisma 迁移(改这些表的 schema 才需要)。
