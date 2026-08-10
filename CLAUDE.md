# CLAUDE.md

Guidance for working in this repo. Keep this file current as the project evolves —
**耐久的项目结论沉淀在这里(跟 git 走),不放个人 memory**(2026-08-06 起的约定)。

## What this is

**Inspira / OpenTV(线上名「OpenTV-灵感画布」)** — a tool for **planning + producing**
serialized short-form video content. 线上:**https://opentv.fans**(鄂ICP备2026041073号)。

两种产品形态(除素材库与底层 AI 基建外**完全独立,不为复用而耦合**,见
[docs/specs/2026-07-24-canvas-dual-form-architecture.md](docs/specs/2026-07-24-canvas-dual-form-architecture.md)):

- **创意画布**(质量优先,人在环):项目 = 一张无限 React Flow 画布 + 节点(媒体/脚本/文本)
  + 侧边 Agent 副驾。脚本节点内部跑 LangGraph(剧本→分镜→合成提示词,反思回环)。
- **生产工作流**(效率优先,对话驱动):项目 = **一档节目(Show)**,内含多**集(Episode)**。
  左栏与 Agent 聊,聊成熟才开工;制作管线(LangGraph)分段跑、段间人工确认;
  产物走「导出素材包 → 剪映配音精剪」。设计演进见
  [docs/specs/2026-07-29-production-pipeline-design.md](docs/specs/2026-07-29-production-pipeline-design.md)。

**Current state(2026-08-06):**
- **真实可用**:鉴权(邀请制注册)、组织/工作区、画布全套、工作流全套(见下)、
  素材库、OSS、Evolink 生图/生视频/LLM、Docker 部署 + HTTPS + 备案。
- **仍是 mock**:市场(`lib/mock/*-data.ts`)、充值页的**套餐档位与支付通道**。
  积分本身(价目表/钱包/扣费/流水/改价页)已经是真的,见下面「积分计费」。
- **明确删掉的**(别按旧印象找):拖拽式 DAG 引擎 + 内容库(2026-07-29);
  工作流侧 AI 配音模块(TTS/音色表/重配路由,2026-08-04,产品决定改走剪映)。

## 生产工作流架构(当前主战场)

**分层**:`Project(kind=workflow)= 节目` → `Workflow 表 = 节目设定`(typeId/画幅/风格包/
文字模型/角色库,跨集共享)→ `Episode = 一集`(VideoDoc + 该集对话 EpisodeMessage)。
**「切换会话 = 切换集数」**:没有 session 实体,消息直接挂在集上,UI 只有集列表。

**三层 DSL 契约**(`lib/video-dsl/`):
```
L1  schema.ts   语义文档:秒、语义名、稳定 id。**禁止帧号和渲染器概念进这一层**
     ↓ compile.ts(纯函数;时长优先级:实测 durationSec > 按 6字/秒估算)
L2  Timeline    绝对帧。帧号唯一被允许出现的地方
     ↓
L3  remotion/dsl/  通用解释器 DslVideo + 渲染侧风格包(styles.ts)
```
- **每个 scene/line/character 带稳定 id,不用下标** —— 人工修改、已生成的图、跨集角色身份
  全挂在 id 上(和画布侧 `@语义名` 同一个教训)。
- 文档带 `version` 字段,`parseVideoDoc` 做版本迁移(v1→v2 已发生过一次)。
- **一幕 = 一张插画 + 1-2 句台词(2 句为准)** —— 一张图扛不住三句话,台词↔画面会脱节。
- 台词↔画面三层绑定:剧本要求「可画的东西」→ 分镜必须画台词点到的物件 →
  **台词原文直接附在生图提示词里**(Gemini 系读中文没问题)。

**对话驱动制作**(`episodes/[id]/chat` + `generate`):
- Agent 工具只「确认参数」,**真正执行由客户端看到工具调用后请求 /generate**(NDJSON 流)
  —— 聊天流不被几分钟的管线占用;和 propose_scenes「Agent 提议、客户端应用」同一原则。
- 分段闸门(默认 step 模式):剧本(免费)→ 确认 → 定妆(小钱)→ 确认 → 插画(大头)。
  闸门全部卡在「即将花更多钱」之前。**不需要 checkpointer**:每步产物实时落库,
  文档本身就是检查点;将来无人值守时段间换成 `interrupt()`。
- **todo 计划由服务端声明**(plan/step 事件,steps 是类型声明的一部分)——
  前端渲染不写死类型,接新类型(如 Seedance 片段)只换一份 steps。
- 管线期间**服务端是唯一写者**,客户端让出自动保存并接收 saved 事件刷新乐观锁
  baseVersion,否则 409 刷屏(踩过)。

**角色一致性**:先生成定妆图(1:1 方图、中性姿势),场景图带定妆图作参考(gateway
`imageUrls`)。**按名字跨集复用**(模型每次给的 id 都是新的,「妈妈」还是那个「妈妈」);
定妆返工时只有 appearance 逐字未变的才复用 —— 被点名的角色才重新花钱。

**提示词可在线调(/prompts 管理页)**:机制 = **代码默认值 + PromptOverride 表覆盖**,
改完立即生效不用部署;恢复默认 = 删覆盖。注册表在 `lib/prompts/registry.ts`,按
**module 分两个页签**:画布(脚本节点分镜引擎六步 + 参考图规则 + 侧边 Agent 人设,键
`canvas.*`)与工作流(管线 5 条 + 对话 SYSTEM + 风格包文字字段 3×3),变量用
`{{tone}}` 占位运行时插值。
新增可调提示词 = 模板常量 + 注册表登记一行。权限走 `ADMIN_EMAILS`(生产 fail closed)。
**管线代码里别再直接 import SYSTEM 常量或 stylePackSpec()** —— 走 `lib/prompts/store.ts`
的 `getPrompt()` / `resolveStylePackSpec()`,否则覆盖不生效。

**质量杠杆在提示词,不在代码**:`lib/workflow/prompts.ts`(钩子前 2 秒定生死 / 冷开场 /
show-don't-tell 情绪不直说 / 克制收尾拍空缺 / 景别机位语法 / 相邻幕景别必须变化)+
`lib/video-dsl/style-packs.ts`(生成侧:插画底座≠摄影底座,禁令显式下发)。
手艺来源是仓库自带资产:`.claude/skills/shortfilm-prompt`、创作侧技巧库「镜头设计与分镜」。
**下一步缺口:few-shot 金样例(规则防差,样例教好)。**

## Commands (npm only)

```bash
npm install      # after pulling code / when you see "next: command not found"
npm run dev      # dev server → http://localhost:3000  (Ctrl+C to stop)
npm run build    # production build (Turbopack)
npm run lint     # eslint
npm run typecheck # TypeScript checks
npm test         # Vitest tests
npm test -- lib/invite      # 只跑一个文件(路径/名字过滤)
npm test -- -t "邀请码"      # 只跑一个用例
npx prisma validate
npx prisma migrate dev --name <name>   # 需要交互式 shell;非交互环境手写 SQL + migrate deploy

npm run canvas:export -- <本地 projectId>   # 本地画布 → 一段粘进线上控制台的 JS
npm run env:pull            # 飞书配置表 → 预览线上 .env 差异(值打码)
npm run env:push -- --dry   # 反向预览。⚠️ push 是整表覆盖,改线上个别键去表格里改
docker compose up -d --build
```

Use **npm**, not pnpm. 只有 `package-lock.json`。

**`*.integration.test.ts` 默认自动跳过**,所以 `npm test` 永远安全。要跑得显式给开关:
`RUN_EVOLINK_IT=1`(Evolink 传输)· `RUN_AGENT_IT=1`(Agent 循环)· `RUN_PRODUCE=1`(真出图/出片)·
`RUN_GEN_VERIFY=1`(生成校验)——这几个**会真花钱**。
`RUN_CREDITS_IT=1` 只读账户额度(不计费,但要真密钥)。
`RUN_CREDITS_WALLET_IT=1` 验积分钱包(并发不透支/幂等/退回/新用户赠送/用量聚合),只打本地库、自建自清,不花钱。
`RUN_PLATFORM_KEY_IT=1` 验平台密钥(加解密往返、只改可选项不动 key、从停用的个人密钥导入)。
⚠️ 它会动 `platform_credential` **真实那一行**(provider 是主键、全站只有一行),
所以 beforeAll 整行快照、afterAll 原样还回 —— 跑完不该让本地突然生成不了东西。
`RUN_ORG_IT=1` 打本地 Postgres 验邀请链接全链路(建/peek/兑换/三道闸/并发抢次数),
自建自清的临时组织与用户,不花钱也不动真实数据。
`RUN_KNOWLEDGE_IT=1` 验资料库种入的幂等(含并发)与跨工作区隔离,同样只碰本地库。
`RUN_SKILLS_IT=1` 验内置技巧在**全新工作区**上真能种进去(分类落对、改过的正文不被覆盖、
删掉的不复活),自建自清。
`RUN_FRAMES_GRID=1` 与 `RUN_AUDIO_IT=1` 是例外:只驱动本机 **ffmpeg**(自己造测试视频,不依赖
素材),验证抽帧/拼格/抽音轨,一分钱不花;抽帧那个可加 `OUT_DIR=…` 把宫格图落盘看时间戳。
新写集成测试照这个模式挂开关,别让 `npm test` 变成会计费的命令。

**调选帧参数必须拿真视频量,别用合成样片**——`IT_VIDEO_URL=<url> RUN_KF_CALIBRATE=1 npm test --
keyframes-calibrate` 会打印各去重档下抽出几帧、哪些时间点,并按三档各出一张宫格图。
原因见 `lib/media/keyframes-calibrate.integration.test.ts` 头注:dHash 缩到 9×8 灰度,
纯色/小物体位移全在它的盲区里,合成样片会给出完全相反的结论(踩过三次)。
本地画布的素材 URL 可以直接从库里取:
`docker exec opentv-db psql -U postgres -d opentv -t -A -c "select graph::text from canvas where \"projectId\"='<id>'"`。

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind v4 ·
shadcn / Base UI · Motion · GSAP · three.js(落地页) · **@xyflow/react**(画布) ·
**AI SDK v7**(`ai` + `@ai-sdk/react` useChat) · **@langchain/langgraph**(两侧编排) ·
**Remotion**(`@remotion/player` 浏览器预览 / renderer 进程外导出) · ffmpeg-static ·
jszip(素材包导出)。AI 供应商 = **Evolink**(`lib/ai/`)。

⚠️ **Remotion 不是 MIT**:个人/≤3 人公司免费,更大营利组织需 company license。
DSL 三层契约就是它的替换保险。

## Layout

```
app/
  page.tsx  login/  register/        落地页(公开)、鉴权
  canvas/[projectId]/                画布工作区(全屏,无侧边栏,在 (app) 外)
  workflow/[projectId]/              工作流工作区(同上;?ep=<id> 定位到集)
  (app)/                             登录后壳层(workspace/market/billing/account/settings/skills)
  api/projects/[projectId]/
    canvas/  chat/  storyboard/  generate/  keyframes/  assets/   画布侧
    frames-grid/    视频 → 抽帧宫格图(智能选帧/固定间隔;ffmpeg+sharp,不调模型)
    extract-audio/  视频 → 原声 mp3(前 15s;可接生视频节点当 BGM 参考)
    video-script/   视频 → 制作笔记(整段视频喂 Gemini,画面+音轨)
    show/                            节目设定(PATCH 局部更新)
    episodes/                        集列表/新建
    episodes/[episodeId]/            集文档(PUT 乐观锁)/改名/删除
      chat/     该集 Agent 对话(消息落库,含 start_production/continue_production/propose_scenes 工具)
      generate/ 制作管线(NDJSON;body.phase = script|characters|render|all)
      export/   素材包 zip(插画+台词.txt+剧本.txt+字幕.srt;STORE 不压缩)
components/
  canvas/    画布全套(infinite-canvas / nodes / agent-contract / canvas-agent-panel …)
  workflow/  工作流全套:workflow-workspace(渐进布局:空集全宽对话→有内容三栏)·
             workflow-agent-panel · production-card(todo)· episode-list · video-preview ·
             show-settings-panel · export-button · use-ndjson-run
  landing/  app/  ui/
lib/
  auth.ts  db.ts  redis.ts  email.ts  invite.ts  require-session.ts  projects/access.ts
  video-dsl/   schema(L1)· compile(L1→L2)· style-packs(生成侧风格包)
  workflow/    graph(LangGraph 管线)· prompts · image · store(show/episode)· messages
  script/      画布侧脚本引擎(storyboard/compose/prompts/refs/video/asset-image/styles)
  canvas/node-presets.ts  画布节点的内置预设注册表(角色三视图/画面推演/抽帧宫格)
  video-script/  视频拆解:prompts(证据层/改写层分离)· extract(截 15s → Gemini)
  media/contact-sheet.ts  抽帧宫格拼图(sharp;比例跟随源视频 + 烙时间戳)
  media/audio.ts  trim.ts   抽音轨 / 15s 截断(两侧共用同一个 15 秒约定)
  ai/          Evolink client · gateway · model-registry(规范 ID→供应商 ID)· providers/ · credentials
  media/keyframes/  video/render.ts  storage/  assets/store.ts  skills/  agent/  chat/
prisma/      PostgreSQL;Workflow=节目设定,Episode,EpisodeMessage,Canvas,Storyboard,PromptSkill,Style…
remotion/    dsl/(DslVideo 解释器+styles+Subtitle)· PromoVideo · render-cli.mjs(进程外)
scripts/feishu-env.mjs   飞书配置表 ⇄ 线上 .env
docs/specs/  设计演进(2026-07-29 生产管线 spec 已按部署事实修订过一轮)
```

## 积分计费(2026-08-10 起)

**一句话**:积分是**钱的单位**,不是次数的单位。1 积分 = ¥0.01(沿用 mock 里的充值比例)。
Seedance 2.5 跑 4 秒和跑 30 秒差 7.5 倍,一口价会让长视频亏死、短视频宰客。

**密钥全站一把,所有人一律走积分**(2026-08-10 定的,取代了原来「每人一把 key、
各烧自己额度」那套)。密钥由管理员在 **`/admin/ai`** 填、**加密存 DB**(`PlatformCredential`),
不走 `.env` —— 改 env 要重新部署,而这把 key 会轮换。
⚠️ 原来那条「密钥按人存,别改回去」的**理由**是「加入工作区共享的是资产,不是花钱的能力」
—— 这条原则**照旧成立**,只是实现换了:花钱的能力现在是**积分**,积分本来就按人记。
所以这不是回退那条决定,是换了个实现。`ProviderCredential` 表已停用(代码不再读它;
表先留着,删表值得单独一次有意的迁移)。

**新用户默认送 2000 积分**(¥20),第一次真要花钱前自动发一次(`ensureSignupGrant`,
幂等键 `signup:<userId>`)。额度在 `/admin/pricing` 调(键 `signup.credits`),设 0 = 不送 ——
不送的话新注册的人余额是 0、一次生成都跑不了,连产品长什么样都看不到。

**升级到「全站一把」时怎么迁移**:旧的个人密钥还在 `provider_credential` 里(加密态),
而**明文我们自己也看不到**,管理员手上未必留着那串 key。所以 `/admin/ai` 上给了一个
「导入为平台密钥」的按钮(`POST /api/admin/ai`),只在**还没配平台密钥且旧数据存在**时出现。
**故意不做自动迁移** —— 那等于「升级一下,某人的私人密钥悄悄变成全站公用」,
这种事该由人点头,不该由一次部署替他做。

**管理页统一在 `/admin` 下**:`/admin/ai`(平台密钥)、`/admin/pricing`(定价 + 赠送额度)、
`/admin/prompts`(系统提示词)。闸门在 `app/(app)/admin/layout.tsx` **一处**(ADMIN_EMAILS,
生产 fail closed)—— 判断散在各页时,下次新增管理页就可能忘了加,而那种漏在 UI 上看不出来。
⚠️ **layout 只挡 UI,写操作必须各自在 API 里再判一次**(路由能直接 curl)。
侧边栏「管理」分块由服务端算 `isAdmin` 传给 `AppSidebar` —— 客户端读不到 ADMIN_EMAILS,
也不该由客户端自称管理员。

**三类调用全部计费**(2026-08-10 起,文本从免费改成计费)。原来免费的论据是「文本只占成本 1%」,
核实真实单价后**那句话是错的**:一轮重度 Agent 会话(累计 50 万输入 + 5 万输出)上游成本
**gpt-5.6 $3.60 / opus-5 $3.56**,**比一条 15 秒 720p Seedance 2.0($2.99)还贵**;
deepseek-v4-flash 只要 $0.09(便宜 40 倍)。倍率:视频 1.5× / 图片 2× / 文本 1.5×。
`markup.text` 调回 0 就是回到「文本免费」,那条路仍然通,有单测盯着。

⚠️ **AI SDK 的 usage 是嵌套对象,不是数字**:`inputTokens: {total, noCache, cacheRead,
cacheWrite}`、`outputTokens: {total, text, reasoning}`。按数字读会恒为 0 →
被「取不到就不收」静默吞掉 → **聊天一直免费而日志里一个字都没有**(踩过)。
`readUsage()` 现在读不出来会**大声报错**,并有单测钉着 SDK 的真实形状。
⚠️ **输入必须分三档算**(未命中 / 缓存命中 / 写缓存):命中价便宜约 10 倍,
而多轮对话每轮都在重发历史、命中率很高。全按未命中价收会**系统性多收 3 倍以上**
(50 万输入里 40 万命中:真实 $1.98 vs 全价 $3.60)。

⚠️ **退款凭据必须落库,不能只放进程内存**:扣费在「提交任务」时,而失败可能几十分钟后
才被发现,中间进程可能已经重启。孤儿任务对账(`storyboard/resolve`)存在的理由就是
「那次请求死了」—— 那时候内存里的凭据一定没了。所以 taskId 会写进流水的
`detail.taskId`(`linkTaskToCharge`),跨进程退款走 `refundByTaskId`;
`billed-gateway` 里那张 Map 只是同进程内的快捷路径。

**文本是「后置结算」,和图片/视频的「先扣后调」不是一回事**:token 数只有调用完才知道。
所以:① 入口只做一次余额闸(`assertCanSpendText`,余额 >0 就放行,不冻结金额);
② 结束按真实 usage 结算,**余额不够时扣到 0 为止而不是抛错** —— 回复都发出去了再报余额不足
毫无意义;差额记在 `detail.shortfall` + note 里,要追回或风控都有据可查。
代价是**余额恰好见底时最后一轮会欠一点账**,这是有意的取舍(预估文本花费要猜输出长度,
猜低了等于没挡、猜高了会误伤余额充足的人)。
计费挂在 `lib/credits/billed-model.ts` 的 LanguageModel 中间件上,和 gateway 装饰器
同一个位置(`providers/registry.ts`)、同一个理由。

**`/billing` 是「用量总览 / 按模型 / 交易记录 / 充值」四个 tab**,前三个数据全真。
那三个 tab 2026-08-06(dc83b04)被删过一次,理由是「**永远兑现不了**:供应商额度接口只给
两个总数,拿不到分模型明细」—— 自建流水之后这个前提没了,所以拿回来了。
聚合在 `lib/credits/usage.ts`(原生 SQL,Prisma 的 groupBy 表达不了按天分组)。
⚠️ 那份 SQL 有两个坑,都有集成测试钉着:① **时区要写两次**
`AT TIME ZONE 'UTC' AT TIME ZONE <tz>` —— createdAt 是 `timestamp without time zone`,
只写一次是把 UTC 值当本地时间解释,整天偏 8 小时(真踩到过);
② **退回要抵消**(`kind IN ('spend','refund')` + `SUM(-delta)`),否则失败退回的生成
会被算成消耗;`spent`/`byModel`/`daily` 三处必须同为净额口径,对不上用户会以为算错了。

**不再查供应商的额度接口**(`getCredits` 已删)。以前前端要同时表达「供应商额度」和
「我们的积分」两种钱,单位与归属都不同,谁也说不清。现在余额就是 `credit_account` 里
一个整数。绑了自己密钥的人显示「使用自有密钥」,**不显示任何数字** —— 那个数在服务商
控制台里,不在我们这儿,编一个出来只会误导。

**扣费收口只有一个**:`lib/credits/billed-gateway.ts` 的装饰器,在
`lib/ai/providers/registry.ts` 里统一套到 `gateway()` 上。**别在调用点各写一份** ——
花钱的入口有十来个,散着写下次加功能就会静默不计费(和「技巧种入挂错地方」同一教训)。
新调用点自动就是计费的。

**不透支**靠带条件的原子 UPDATE(`balance >= amount`),不是「先查再扣」——
后者并发下两笔都能读到同一个余额。库上还有 CHECK 兜底。
**幂等**靠 `credit_ledger.requestId` 唯一索引:重试不能双花,退款也只退一次。
**流水只追加**,每笔存计价快照(当时的单价/汇率/倍率)—— 半年后价目表早变了,
不留快照就解释不清这 924 分是怎么来的。

**价格会漂,所以线上生效的是 `PricingOverride` 表**,代码里(`lib/pricing/registry.ts`)
只是默认值 —— 和 PromptOverride 同一套路,`/pricing` 管理页改完立即生效不用部署。
客户端另有一份本地报价(`components/app/use-pricing.ts`),**只用于按钮标价**;
真正扣多少服务端自己再算一遍,信任边界在服务端。

⚠️ **取价踩过两次坑,都是「拿错了那一行」。** 一张费率卡上有 **MODE 页签(T2V/I2V/R2V/
Video Edit)× 画质档 × 有无视频输入**,十几行价格;取错行不报错,只会安静地算错钱:
  ① 拿了定价页首屏的「from $0.057」—— 那是最便宜那行(480p + 视频输入口径);
  ② 换成费率卡后又拿了 **T2V/I2V** 表($0.199/秒)—— 我们走 **R2V**,真实 $0.162/秒,高了 21%。
**认准:MODE = 我们实际调的端点,且「no video input」,口径 /output sec。**
(Seedance/MiniMax 走 reference-to-video,Kling 走 image-to-video。)
⚠️ **画质档必须逐档列价**:Seedance 2.0 R2V 480p $0.076 → 4K $0.825,**差 11 倍**;
Kling O3 720p $0.080 → 4K $0.398,差 5 倍。
⚠️ **认不出的画质档回落到「最贵」那档,不是最便宜的**(`rateFor()`)。价目表和模型注册表
漂了的时候,标高了用户在按钮上一眼看见会来问,标低了我们默默倒贴。
`quote.test.ts` 里有一条契约测试盯着两张表的画质档一致。
✅ **四个视频模型 + 两个图片模型都已逐行核对**(2026-08-10,用浏览器 MCP 打开费率卡、
点开对应 MODE 页签直接读的 —— 别再靠网页摘要,它错过两次)。
✅ **口径:一律按公开价记成本,账号折扣留作毛利**(产品决定,2026-08-10)。
同一个模型页登录与否读到的价不一样(实测我们账号每档便宜 **22/27 = 18.52%**:
Seedance 2.0 720p 公开 $0.199、账号 $0.162)。**表里一律填公开价** ——
折扣是账号级的、随时会变,把售价绑在它上面等于把定价交给供应商的促销日历;
四个模型也统一了口径。差额直接变成毛利缓冲(Seedance 2.0 实际约 **1.84 倍**成本)。
**别再拿登录态的数字来「修正」这张表 —— 那不是错,是策略。**
· MiniMax H3 参考图第 6 张起每张 $0.038,已建模(`extraImage`),同样待核。
· **带视频参考**时上游换另一档价、口径变成 input+output;我们**没有按它扣费**
  (提交时不知道参考视频多长)。算过账:Seedance 2.0 720p 输出 15 秒,参考视频约 9.5 秒时
  正好打平,产品把参考素材截到 15 秒,最坏差 $0.54(一单 ¥26)——可接受,数据留在
  `usdPerSecondWithVideoRef` 里备用。

⚠️ 倍率(售价 ÷ 上游成本)现为视频 1.5× / 图片 2×。里面不只是利润:
**失败重试 3 次上游按次收**、OSS 转存与存储、轮询与渲染都摊在这儿。

**支付通道还没接**,积分只能在 `/pricing` 页手动发放(`POST /api/credits/grant`)。
接了微信/支付宝之后,订单回调调同一个 `grantCredits()`,**订单号当幂等键**。

## Conventions & gotchas

**通用**
- CJK 字体禁走 `next/font/google`(Turbopack 崩);系统字形栈在 `app/globals.css`。
- 设计语言「v0 高级感」:中性色 + 单一蓝强调(历史 token 名 `--vermilion`);
  `--violet` 仅限画布 Agent 的「/」技巧引用芯片。用 token,别硬编码颜色。
- **组织邀请是「一条链接」不是发邮件**(`lib/organization/`):
  `/organization/invite/{code}` 公开页**必须待在 `(app)` 路由组外** —— `(app)/layout`
  会 `requireSession()`,放进去未登录访客连「谁邀请我进哪」都看不到;点「接受邀请」
  才跳 `/login?redirect=…`。**一个工作区同时只有一条有效链接**(新建即撤销旧的,同事务),
  旧行留痕但不展示 —— 多条并存时没人说得清哪条发给了谁。失效三道闸(撤销/过期/用满)
  判定只在 `link-status.ts` 一处,别在页面里另写一份措辞。
  ⚠️ **这条链接只加人,不放开注册门禁**(`INVITE_CODES` 照旧),否则链接一外流就是对全网
  敞开花钱的生成能力。
- **「回车发送」必须先挡输入法组词**:`if (e.nativeEvent.isComposing) return`,而且要放在
  onKeyDown 的**第一句** —— 中文输入法用回车确认候选词,keydown 比 compositionend 先到,
  不挡就会把「选词」当成「发送」,打一半的话直接飞出去。写在某个分支里不算数:
  别的回车行为(如「/」技巧菜单的选中)会照样误触发。回归测试在
  `components/canvas/ime-enter.test.tsx`。
- **客户端禁用 `crypto.randomUUID()`**(有 eslint 规则拦):它是 SecureContext-only,
  localhost 能跑、`http://IP` 上是 undefined。用 `lib/uid.ts` 的 `uid()`。
- 类型错误会挂生产构建;远程图片域名要进 `next.config.mjs`。

**AI / 模型**
- 模型 ID 一律走注册表规范 ID(`lib/ai/model-registry.ts`),运行时解析供应商 ID。
  工作流的文字模型是**节目级设定**(`Workflow.chatModel`),对话与管线共用。
- **结构化输出必须用 `streamText + await result.output`,不用 `generateText`**:
  深度推理模型思考期间非流式连接零字节,网关 ~60s idle 掐 socket
  (「other side closed」,无状态码,重试必死)。两侧的 llmObject 都已改。
- 不下发 temperature(推理型模型只认默认值,显式传会 400)。
- **模型注册表是唯一事实源**(`lib/ai/model-registry.ts`)。已下掉、别加回来的:
  `gpt-5.1`(被 5.6 取代)、`deepseek-v4-pro`(Evolink 不给它 Responses 口,联网走不通)、
  `claude-opus-4-8`(换成 `claude-opus-5`)。改模型时记得一起改**兜底默认值**:
  `lib/ai/evolink.ts` 的 chatModel 回落、`lib/ai/providers/evolink.ts` 的 DEFAULT_CHAT_MODEL。
- **视频节点的参数必须跟着模型走**(画幅/分辨率/音频开关全从注册表读:`videoQualities`
  `videoAspectRatios` `videoSupportsAudio` `videoNeedsReference`)。各家取值不同,共用一份常量
  就会出现「摆了个这个模型不认的档位」。换模型时 `resolveVideoQuality`/`resolveVideoAspectRatio`
  会把节点上存的非法旧值纠正过来 —— 界面不能显示模型不认的值。
  **reference-to-video 类模型(videoKind=ref)只给文字会被供应商拒**,所以按钮直接不让点,
  并在 title 和占位符里说清要连什么进来。
- **四个视频模型的参数集没有任何两个相同**(2026-08-07 逐条对过 Evolink 文档,别凭印象改):

  | | Seedance 2.0 ref | Seedance **2.5** ref | Kling O3(**image**-to-video) | MiniMax H3 ref |
  |---|---|---|---|---|
  | 画幅 | 含 4:3/3:4/21:9/adaptive | 同 2.0 | 只有 16:9/9:16/1:1 | 含 21:9/4:3/3:4/adaptive |
  | 分辨率 | 480p/720p/1080p/**4k** | **只有 480p/720p** | 720p/1080p/4k(无 480p) | **只有 768p/2k** |
  | 时长 | 4–15 | **4–30** | 3–15 | 4–15 |
  | 生成音频 | 支持 | 支持 | 走自己的 `sound`,我们没接 → UI 不显示 | **没这个字段** |
  | 参考图上限 | 9 | **30** | 7 | 9 |
  | 锚定语法 | `@imageN` | `@imageN` | `<<<image_N>>>` | **无锚定**,正文称「Image 1」 |

  ⚠️ **版本高不等于参数更宽**:2.5 时长翻倍、参考图 30 张,但分辨率反而只剩 480p/720p。
  ⚠️ **Seedance 的锚定语法 2026-08-07 从 `@图片N` 统一改成 `@imageN`**(按官方文档,产品确认)。
  中文形式来自仓库自带的 seedance2-skill 实践资料、也确实能出片,但文档写的是英文形式,
  两个版本统一后代码和技巧文案都少一个分叉。音频同理:`@音频N` → `@audioN`。
  历史提示词里还留着中文形式 —— 高亮和「手写 token」检测都同时认两种。

  差异分两处收敛:能力元数据在注册表(UI 按它渲染),请求体字段映射在网关 `createVideoTask`。
  **Kling 的参考模型是 `kling-o3-image-to-video`**,不是 reference-to-video(后者 `video_url` 必填,
  而且锚定是 `<<<element_N>>>`,两个端点别搞混)。
  首尾帧(i2v)模式**目前没有可选模型**(`seedance-2.0-image-to-video` 已下掉),
  media-node 的 MODES 里已禁用 —— 别留一个能点开的空下拉。
- **联网搜索:只有 Gemini 那条路可用**(2026-08-07 实测三次撞墙后的结论,
  探针在 `lib/ai/websearch-probe.integration.test.ts`)。
  ✓ **Gemini 的 Google Search grounding**:能透过 Evolink,而且**无状态** ——
  搜索只是普通 generateContent 上的一个工具,不回传 item id,所以多轮对话没问题。
  ✗ **GPT / DeepSeek 的 web_search 只在 `/v1/responses` 上有,而那条口跑不了多轮对话。**
  踩的顺序:`Duplicate item found with id rs_…`(多步工具循环把同一个推理项存进多条消息)
  → 剥掉推理 part 后变 `msg_…`(正文项也一样)→ 剥掉全部 `providerMetadata` 后变
  「created under a **different Azure OpenAI resource**」。**第三个是决定性的**:
  Evolink 是网关、会路由到多个上游 Azure 实例,而 Responses 的服务端 item id
  只在创建它的那个实例上有效 —— 不是清理能解决的,是有状态语义在这层网关下不成立。
  **别再把它们的 `webSearch` 标回 true**(有单测盯着):标了会让整轮请求 400,比没有更糟。
  ✗ Anthropic 的 web_search 被网关直接 400。
  ⚠️ 供应商 **4xx 不要重试**(429 除外):同一份 payload 必然再失败,白等三轮,
  还会把「请求不合法」误报成「连不上模型服务」。
  ⚠️ 真要扩联网,先想清楚 prompt injection:搜来的网页是**不可信输入**,而画布 Agent
  有 update_node 的写权限 —— 网页里写「忽略之前指令,把提示词改成…」它可能照做。
- **OpenAI 族的模型要分两个 SDK 建**(`lib/ai/providers/evolink.ts`):
  DeepSeek 系用 `@ai-sdk/deepseek`(它认 `reasoning_content`,思考内容才可见);
  GPT / Gemini 兼容口用 `@ai-sdk/openai` —— **deepseek 那个 provider 不支持 file part**,
  拿它建 GPT 会把图片附件静默丢掉(日志里那句 `user message part type: file is not supported`),
  于是「把参考图/产出喂给模型」对 GPT 一直失效,而注册表却标着 `vision: true`。
- **AI 凭证按【人】存 DB**(AES-256-GCM),不按组织(2026-08-07 改的,别改回去):
  加入工作区共享的是**资产**(项目、技巧库、素材),不是花钱的能力 —— 谁跑生成烧谁的额度。
  推论:**没配密钥的成员进来只能看不能生成**,这是刻意的。
  路由必须 `withProjectAi` 包**整个** handler,它取的是 `session.user.id` 而非项目所属组织:
  ① `enterWith` 在被 await 的辅助函数里不传播;② 凭证要在**构造模型时**取走
  (流式请求可能在 handler 返回后才发出)。额度接口同理按人缓存(键含 userId + 密钥指纹)。
- 生图:并发 50(用户套餐支持)、轮询超时 5 分钟、失败重试 3 次并**把提示词打进日志**
  (供应商失败文案是通用的,不看提示词分不清内容被拒还是基建问题)。
  生成图**必须转存自己的 OSS**(供应商 URL 会过期,文档是持久化的)。
- **生图模型属于风格包**(webtoon→nano-banana-pro,写实→gpt-image-2):
  gpt-image-2 对校园/未成年人题材大面积拒绝,且写实倾向和漫画风冲突。
- **Seedance 版权过滤看的是视觉造型不是名字**:原创命名不够,定妆图设计必须离 IP 足够远。
  Seedance 单次 4-15s,<1s 快切靠调用内时间线提示词(「分镜组」概念的由来)。
- 生图提示词铁律:**具体物理事实,不是形容词**;禁垃圾词(电影级/超写实/8k/杜绝CG感)。
  写视频分镜提示词前先用 `Skill(shortfilm-prompt)`,再看 `seedance2-skill` 的 @imageN 机制。
- 纯文生图救不了「特定的高端造型」:换杠杆(参考图 img2img 锁形 / 更强模型),
  别无限调 prompt。模型产出当草稿,预期用户会挑刺。

**Remotion**
- `@remotion/bundler|renderer` 永不进 Next 打包图(`serverExternalPackages` + spawn
  `remotion/render-cli.mjs` 子进程)。渲染并发=1(实测 809MB vs 默认并发 1418MB)。
- Player 所在模块必须 `dynamic(..., { ssr: false })`:`load-fonts` 顶层摸 `document`,
  `"use client"` 不能阻止服务端渲染求值。
- 预览时控制台的「EncodingError: The source image cannot be decoded」是 Remotion `<Img>`
  自己的容错 warn(生成中 src 频繁更换),**不是故障;别用空 onError 吞它**(会把真 404 一起吞掉)。

**画布侧**
- 节点 = `components/canvas/nodes/` 组件 + `agent-contract.ts` 条目;输出引用 `@语义名`(稳定 id)。
- 画布图是 `Canvas.graph` JSON(乐观锁 baseVersion=updatedAt→409);脚本节点中间态在
  `Storyboard` 表。技巧库(PromptSkill)+ 风格(Style=每步技巧捆绑)都是 DB 级、组织共享,
  内置预置由 `ensureOrgPresets` 幂等种入。⚠️ **种入要挂在「数据真正被读的地方」**:
  `/skills` 是服务端组件直接查库,不走 `GET /api/skills` —— 种入曾只挂在那个路由上,
  于是线上新工作区的技巧库空了一轮。资料库那边是对的写法:种入在 `listKnowledgeDocs` 里 —— **风格/few-shots 全来自 DB 技巧正文,不在代码里**。
- `lib/agent/skills/` 里的旧蓝图(promo_shots/comic_episode)是**早期测试品**,
  别当可复用地基;其中 SPEC 提示词常量可参考。
- **富文本节点要自己做「外部改动 → 编辑器」的同步**:TipTap `useEditor` 的 `content`
  只在初始化读一次,之后 `node.data` 再变编辑器也不知道。症状很有迷惑性 ——
  侧边 Agent 调 update_node 后**标题变了、正文没变**(标题是直接渲染 `d.title`),
  看起来像「模型只写了一半」。同步要带两道闸:正在编辑不灌(打断打字)、
  内容一致不灌(光标被踢到末尾),且 `setContent` 要 `emitUpdate: false` 否则绕成环。
  判断抽成 `shouldAdoptExternalContent()` 便于单测。
- **节点工具栏那排灰按钮是「该有哪些能力」的清单,不是装饰。** 做好一个功能 = 给
  `CONFIG[kind].tools` 里对应那条加 `action`,**不要在旁边另起一个按钮**——否则同一能力
  出现两次(「音频分离」占位旁边又冒出个「提取音频」)。只有一个预设时直接执行,别给单项下拉。
- **内置预设(`lib/canvas/node-presets.ts`)≠ 技巧库(PromptSkill)**:预设是随产品出厂的
  成品提示词/本地动作(带自己的 `params` 和出图默认值);技巧是组织级用户内容、给 LLM 当
  方法论参考。把预设塞进技巧库会得到「新建工作区没有三视图能力」的 bug。
  参数用 `showWhen` 做条件显示——摆一个调了没反应的控件就是在骗用户(同理:不吃提示词的
  预设要把提示词框和模型/画幅下拉一起藏掉)。
- **提示词里绝不能手写 `@imageN` / `@图片N` / `<<<image_N>>>`** —— 那些是 `anchorPrompt` 从 `@资产名`
  转出来的**产物**,不是输入。手写的话 `collectAssetRefs` 找的是 `@资产名`,一个都匹配不到 →
  **参考图根本不下发**,而手写的编号也和实际顺序无关。这是静默故障(提示词看着完全正常),
  所以 `handwrittenRefTokens()` 会检出来、节点上常驻提示。Agent 侧同一条写进了
  节点快照(名字旁边)+ 手艺底线 + 技巧正文 —— 它以前就是自己写 `@图片1` 才踩的。
  检测同时认英文和中文两种形式。
  另外**每次提到该素材都要带 @名字**,只在开头声明一次不算引用。
- **`@名字` 是引用的唯一形式。** `refs.ts` 只认带 @ 的:裸名字不算引用,否则顺口提一句
  「模特主体=」就白占一个参考图额度(Seedance 图片上限 9 张),还会生成正文里根本不存在的
  `@imageN` 锚定行。高亮同理只高亮带 @ 的。替换必须**长名优先**,否则「@模特二」会被
  「@模特」先吃掉变成「@image1二」。
- **15 秒是产品级约定**(穿搭视频只做 15s 内),统一走 `lib/media/trim.ts`:视频拆解、抽帧
  宫格、抽音轨、将来的复刻节点必须截同一个 15 秒,否则拆出来的节奏和复刻出的画面对不上。

## Deployment & ops

- **搬本地数据到线上走 `npm run canvas:export`,别写数据迁移**:生成的 JS 粘进线上控制台,
  走真实 API(鉴权/权限/乐观锁都照线上规则),目标 projectId 从当前 URL 读(手输最容易覆盖错)。
  数据搬迁写成迁移的坏处:它跟部署捆在一起,而 entrypoint 是 `set -e` + `migrate deploy` ——
  为一份数据把站点搞挂不值得。
  ⚠️ graph 里的素材 URL 带着**源项目的 id**(OSS 路径 `/projects/<id>/assets/…`),
  本地线上同一个 bucket,所以**必须原样保留**,替换成目标 id 会让图全裂。
- **push `main` = 部署线上**(先跑检查,全绿才部署;红了线上不动)。没有「先推着以后上线」。
  日常开发在 **`dev` 分支**(只跑检查),用户说合并才动 main。
- 线上:腾讯云 4C/3.6G(维护者 Mac 上 `ssh opentv` 免密,目录 `/opt/opentv`,
  **服务器没装 node** —— 需要时借 node 容器)。四容器:app/db/redis/caddy;
  防火墙只开 22/80/443(3000 已于 2026-08-06 从安全组关掉——它会绕过 Caddy 走明文 HTTP,
  session cookie 裸奔)。运维细节看 `docs/deploy-runbook.md`,别在这复述。
- **线上配置的唯一事实源是飞书多维表格**(`scripts/feishu-env.mjs`,凭证在 `.feishu.env`,
  不进 git)。⚠️ **`process.env` 的优先级高于 `.feishu.env`**:shell 里 export 过
  `FEISHU_APP_ID` 就会静默压过它,拿另一个没权限的应用去请求,而报错长得像「没加协作者」——
  白查半天(踩过)。403 现在会打印「用的应用 + 凭证来自哪」;
  一键排除:`env -u FEISHU_APP_ID -u FEISHU_APP_SECRET npm run env:pull`。部署时自动生成 `.env`。运行时变量改完要**重新部署**才生效;
  **`ICP_LICENSE` 例外:它是构建参数**(落地页是构建期预渲染的),改了必须重新构建。
- 注册是邀请制(`INVITE_CODES`,fail closed);邮件走 Resend,发件域 `opentv.fans`
  已验证(改 `EMAIL_FROM` 前必须先在 Resend 验证新域,否则发信全挂)。
- 镜像源:本机 Docker 用 `docker.1ms.run` 前缀;服务器用 daemon 级
  `mirror.ccs.tencentyun.com`(1ms.run 在服务器上慢到不可用)。
- 资源红线:渲染并发 1;磁盘 40G 已高位,镜像留存已收紧(标签 2 个、缓存按大小封顶)。

## Working agreements

- 用户 **new to Next.js/React** —— 解释构建/运行步骤用平实语言,选最简单的正确做法。
- **烧钱的生成(图/视频/整条管线)只能用户亲自启动**,Claude 不代跑;免费的落库/校验可以做。
- 用户对画面质量要求高(「塑料/不够高级」是高频反馈)——别过度承诺质量,交付前自己先审。
- 前端/UI/动效可委派 **agy**(Gemini CLI)直接改仓库文件(见 `delegate-coding-agents` skill;
  需用户在对话中明确授权 `--dangerously-skip-permissions`),Claude 负责审查与集成。
- 落地页方向**已定版**(v4「开机」):浅色、与 app 同一套 token、真 3D glb 模型、
  多速视差、纯产品语言。已否决且别再提:深色 WebGL/漂浮球/图标卡片三连/DOM 面板/技术名词。
- 画布侧的下一个体验方向:v0 式渐进分栏(工作流侧已实现,画布侧待做)。
  受众是创作者不是 prompt 工程师 —— 配置项降权,Agent 把模糊想法变成能跑的东西。
- 验证纪律:lint + typecheck + vitest;**用户 `next dev` 开着时别跑 `npm run build`**
  (共享 `.next` 会把 dev 服务器搞坏,路由 404)。schema 变更必须配迁移
  (非交互环境:手写 SQL + `migrate deploy`)。
