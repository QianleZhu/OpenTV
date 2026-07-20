# Inspira 交接文档 (Handoff) — 2026-07-20

面向**新会话**。先读:根 [CLAUDE.md](CLAUDE.md)(尤其新增的「**Core architecture principle**」章节)、
`.claude/.../memory/MEMORY.md`(自动加载的跨会话记忆)、
[docs/specs/2026-07-20-authoring-vs-production-split.md](docs/specs/2026-07-20-authoring-vs-production-split.md)(核心架构决策)。
本文补充「**当前在做什么、进度、下一步、坑**」。

---

## 0. 一句话现状

**已从「Claude 手动出片」转向「建产品功能让 Agent 出片」**(2026-07-20 下半场,见 §8 + 记忆 [[type-and-skills-modules]])。
产品侧已建成并全绿(typecheck + 334 单测):**微电影 TYPE**(schema + 零-agent 哑生产蓝图)、
**手选类型**(意图识别已删)+ **系统提示词查看面板**、独立 **技巧库(Skills)模块** + Agent 渐进式 `read_skill`。
环太平洋短片本身仍是那条在做的内容(~58s,16:9);**下一步:走通产品流程做一条(手选微电影 TYPE → 起草分镜组进内容库 → 定妆 → 生产)。**

> 环太平洋前期资料仍有效(§2-§6):概念、5/6 段结构、承接链、定妆方向、已验证的生产能力。
> **单帧视觉质量未达标**(用户嫌塑料,见记忆 [[user-high-visual-quality-bar]])——换杠杆:参考图图生图 / 更强图像模型,待用户定。

## 8. 产品功能(本次会话新建,全绿)

- **微电影 TYPE**:内容模板 `film` 重构为「基础设定 / 氛围画质 / 分镜组[时间码·景别·构图·运镜·画面·同期声·衔接] / 定稿视频提示词」(`lib/content/templates.ts`);`filmSkill` 加 **`film_production` 零-agent 哑生产预设**(`lib/agent/skills/film.ts`);`AGGREGATE_MAX` 5→9。
- **意图识别删除 + 手选 type**:删 `lib/agent/intent*.ts`;chat route 从前端 `type` 取 `getSkill`;新 `GET /api/projects/[id]/agent/system-prompt`(类型列表 + 装配后系统提示词,前端有选择器 + 查看面板)。
- **技巧库(Skills)**:`PromptSkill` 模型(迁移已应用)+ store/校验/CRUD API + 独立页 `/projects/[id]/skills` + 配置弹窗 Skills tab(勾选);`AgentConfig.enabledSkillIds` + **`read_skill` 工具**(元数据进系统提示词、按需取全文);已灌 4 条种子技巧。
- UI 交给 agy、Claude 审+集成+验证(见 [[delegate-agy-direct-edits]])。**未提交**(工作树含本次全部改动)。

> 版权:同人翻拍 + 用了环太平洋主题曲——**自用/demo/练管线 OK,公开发布需授权**。别复制任何原片素材,是"AI 生成的致敬向新素材"。

---

## 1. 最重要:核心架构决策(必读,本次制作的总纲)

**创作(智能) vs 生产(执行) 必须分离**(2026-07-20 定,已写进 CLAUDE.md + 上面那份 ADR + 记忆):

- **Agent = 设计时大脑(创作)**:起草逐镜详细提示词 + 选参考素材 → **写进内容库(可编辑字段)**,不直接喂生成。
- **人工审查关卡(必需)**:在内容库审/调提示词与参考素材。现阶段没提示词沉淀,做精品**必须人审**。
- **Workflow = 运行时哑执行器(生产)**:确定性解析字段 → 传(参考图 + 参考音 + 定稿提示词 + 时长)给 Seedance/TTS → compose。**生产 DAG 里零 agent 节点。**
- **TYPE = { schema + 配套 workflow blueprint }** 是耦合单元、用户可 fork/二次开发;改 TYPE 是设计时动作(Agent 协同改、校验兜底)。
- 要求越高 → 越需要 workflow(不是越少)。

**对本次制作的直接含义**:按 **authoring-first + 分阶段 + 人审** 来做,别一路冲到底。
⚠️ 注意:现有的 `lib/workflow/cola-promo.integration.test.ts` **还是旧结构**(工作流里有 `vidp` agent 节点【运行时】现编提示词)——这正是被否定的形态。本次理想做法:**内容库存"定稿视频提示词"字段 + 生产工作流去掉 vidp agent 节点(改 `content_input → extract(视频提示词) → generate_video_reference`)**。过渡也可先用 vidp agent 产出提示词、但**把产物落进内容库让用户审**后再生成。新会话按情况权衡,但方向是"哑工作流 + 定稿内容"。

---

## 2. 当前创作:《环太平洋 · 危险流浪者号》

### 概念
暴雨夜,危险流浪者号 vs Kaiju 巨兽。不靠对白,靠**机甲厚重感 + 重工业机械美感 + 怪兽搏杀冲击**。
剪辑跟主题曲弧线:**铺垫 → 吉他 drop(登场)→ 驱动段(搏杀)→ 收束(终结)**。

### 5 段结构(~58s,5 个分镜组,卡音乐)
| # | 段落 | 音乐 | 内容要点 |
|---|---|---|---|
| G1 | 风暴中苏醒 ~12s | 铺垫 | 暴雨夜海/闪电/远处巨影;反应堆蓝光亮起,活塞/油泵/齿轮机械苏醒特写,脚步震地 |
| G2 | 英雄登场 ~10s | **drop 砸下** | 机甲全身英雄镜头,雨中低角仰拍,胸口反应堆炽蓝,直升机/城市作比例,缓步逼近 |
| G3 | 巨兽来袭 ~12s | 驱动 | 海面炸开 Kaiju 破水咆哮,生物荧光;机甲摆战斗架势,双巨物对峙 |
| G4 | 钢铁搏杀 ~12s | 驱动·快剪 | 近身多机位快剪:火箭飞拳、金属碰撞火花、液压发力、怪兽血喷、撞穿建筑 |
| G5 | 终结一击 ~12s | 收束 | 决定性一击(等离子炮/终结重拳),巨兽倒下,机甲雨中英雄姿态,缓拉环绕定格 |

### 定妆锚(阶段 2 生成 → 人审 → 存资产 → 生产引用)
- `@图片1` 危险流浪者号:蓝灰装甲人形机甲,胸口双涡轮反应堆炽蓝,巨型液压关节/铆钉/磨损战损金属,重工业质感。
- `@图片2` Kaiju 巨兽:两栖巨兽,生物荧光(蓝绿)、粗粝皮肤、獠牙。
- 环境风格锚(写进每镜提示词):暴雨夜、翻涌海面、霓虹沉城、冷工业蓝 + 反应堆炽蓝/火花暖橙。

### 视听/声音方向
- 电影级:低角度比例镜头、体积光、镜头光晕、macro 机械细节、地面震动、关键帧升格慢镜、缓慢有重量的运动。
- 声音:每镜 Seedance **同期特效音**(油泵加压嘶鸣/液压/伺服/金属碰撞轰鸣/齿轮/雷暴/水/怪兽咆哮/拳击闷响);**BGM = 环太平洋主题,drop 对齐 G2**;禁多余配乐。
- 规格:16:9(合成可加 2.39:1 黑边做电影宽银幕)。

### 已上传资产
- 配乐 OSS:`https://inspira.oss-cn-hangzhou.aliyuncs.com/projects/pacific-rim/assets/music/Pacific-Rim-feat.-Tom-Morello-.m4a`(全曲 295s;合成时选起点让 drop 对齐 G2)

### ✅ 4 个概念问题已定(2026-07-20 用户拍板)
1. 机甲设计:**致敬向原创机甲**(离 IP 远点)。← 技术上也对:Seedance IP 过滤很凶,写具体 IP 名会被拦。
2. 画幅:**16:9 生成 + 合成加 2.39:1 电影宽银幕黑边**。
3. 结构:**定为 6 组**(拆搏杀为「G4 近身缠斗 + G5 重击飞拳」,~69s)→ 生产侧需把 `AGGREGATE_MAX` 从 5 提到 6(一行常量)。
4. 人声:**纯 SFX + 音乐**(不做旁白)。

### 🎬 已装「专业导演级」提示词 skill(2026-07-20,见记忆 video-prompt-craft-skills)
用户指出「之前的提示词太业余」→ 从 GitHub 装了两个高星 MIT skill 进 `.claude/skills/`:
- **`seedance2-skill`**(⭐2877)= Seedance 2.0 模型机制(`@图片N` 语法、约束、结构公式、时间分段)。
- **`shortfilm-prompt`**(⭐277)= 电影手艺(5 段式 + 真实机身/镜头名 + 呼吸感句 + 同期声 + ≥2 战损 + 留白收尾 + 七条硬规则/自检表 + 56 模板,含 sci-fi-space/movie-trailer/50招运镜库/机甲战斗范例)。
**阶段 1 起,写每一镜提示词前先走这两个 skill**(先 shortfilm-prompt 定手艺,再 seedance2-skill 落 @图片N)。

---

## 3. 已验证可用的生产能力(真机跑通,别重复验证)
- ✅ Evolink chat / **seedream-4.5 生图** / **Seedance 参考图视频**(`@图片N` 一致性)/ **TTS**(清凉女声 `zh_female_shaonv`)/ **OSS 上传** —— 全部真机通。
- ✅ **compose 节点**(Remotion 子进程渲染)→ 拼接 + **黑金字幕** + **三层混音**(片段特效音 + 逐段配音 + BGM)—— 出过 18s 与 **60s** 成片。
- 效果参照(上一条可乐 60s 成片):`.../assets/compositions/665e0763-7be5-4d3d-8f55-dfd93216303e.mp4`(同项目 OSS)。

## 4. 工具与怎么跑(复用这些脚本作模板)
都是 **vitest 门控集成测试**(默认跳过,读 `.env`,结果写到 `*_OUT` 文件)。
- `lib/workflow/cola-promo.integration.test.ts` = **建内容 + 搭图 + 跑图 + recompose + prompt-preview** 的完整范例。
  阶段:`RUN_COLA=build`(免费,建内容+工作流+校验)/`run`(跑整图)/`compose-test`(复用素材测合成)/`recompose`(从最近 run 素材重跑合成)/`prompt-preview`(廉价预览提示词)。
- `lib/ai/produce.integration.test.ts` = 底层能力/素材:`RUN_PRODUCE=hero`(生英雄图)/`video`(Seedance 参考图视频)/`music`(传 BGM,`MUSIC_PROJECT`+`MUSIC_SRC`)。
- `lib/ai/verify-gen.integration.test.ts` = OSS/TTS 验证。
- 关键 IDs(FK 用现有的):project `cmrg4j6e10001x2pytuatgigk`,user `n4rorOLtx0oi4SK57tk3FHOrh3BZvHjs`。(环太平洋若要独立项目,可 `lib/projects.ts:createProjectWithUniqueSlug` 新建。)
- 建内容:`createContentObject({projectId,createdById,name,kind,schema,data}, prisma)`(`lib/content/store.ts`)。
- 建工作流:`processAgentGraph` 那套(`buildInitialConfig→validateGraph→findDanglingRequiredInputs→findTemplateIssues→autoLayout`)→ `prisma.workflowDefinition.create`。跑:`triggerWorkflowRun({projectId,workflowId,createdById,itemIndex?})`(进程内跑,不用起 Next)。

## 5. 关键坑(别再踩;详见记忆)
- **Remotion 渲染必须走子进程**(`remotion/render-cli.mjs`);`@remotion/*` 绝不进 Next/Turbopack 图(否则 esbuild README / `node:` 外部模块报错)。节点里也不 import 渲染实现——用引擎注入的 `context.renderVideo`。
- **中文字体已子集化到 4MB**(`public/fonts/NotoSansSC.ttf`);`load-fonts.ts` 的 `delayRender` 超时 120s。长片渲染别换回大字体。
- **aggregate 最多 5 个输入端口** → **≤5 分镜组**(本次正好 5)。要更多得 bump `AGGREGATE_MAX`。
- **chatComplete 不解析 canonical 模型 id**(直接传 `gpt-5.1` 会 400);agent 节点走 `getAgentModel` 会解析。廉价 preview 用默认模型(不传 model)。
- **Seedance**:`@图片N` 语法是「名字=@图片1」(noun 是 图片/视频/音频);用 `generate_video_reference`(支持多参考图 + 音频 + 自动拼映射,≤9 图);`generateAudio:true` + 提示词明确「禁 BGM、保同期特效音」。参考图上限 9。
- **别在 dev 开着时 `npm run build`**(共享 `.next` 会污染 → 路由 404)。验证用 `npm run typecheck` + `npx vitest run`。
- **本地代理 fake-ip** 可能挡 OSS/外网(本次没挡,但注意;真机拉不到 OSS 时放行 `*.aliyuncs.com` 或关代理)。
- **npm only**;改 `schema.prisma` 才要 Prisma 迁移(改工作流图 JSON 不用)。

## 6. 下一步(按阶段门,每门用户审过才过)
- **阶段 0 创意** —— ✅ 已出,**等用户回上面 4 个问题**。
- **阶段 1 逐镜详细脚本** —— ✅ **已起草 6 组完整脚本 → [docs/pacific-rim/shot-script.md](docs/pacific-rim/shot-script.md)**(用户定的**结构化规范**:`【基础设定】+【氛围与画质】(全片共享头)` + 每组`【画面内容】`逐镜[景别/构图/运镜手法/画面内容/同期声];硬规则已折进:IMAX+Panavision C 35mm f/4、呼吸感句、≥2 战损、同期声、留白收尾、禁 IP 名)。**待用户逐条审** → 定稿进内容库。
- **阶段 2 定妆** —— 生成 `@图片1` 机甲 + `@图片2` Kaiju 英雄图(seedream-4.5,16:9),用户审(不行重生)→ 存资产。
- **阶段 3 逐镜生成** —— 每组 `generate_video_reference`(引用定妆图 + 定稿提示词 + 时长,开特效音)+ 必要 TTS;用户审,单镜不行只重跑那镜。
- **阶段 4 合成** —— compose:拼接 + 字幕(如有)+ 三层混音 + BGM(环太平洋主题,drop 对齐 G2)+ 可选 2.39 黑边 → 成片,用户审。

## 7. git 状态(main 线性,本次会话新增提交)
`compose 节点 + 以内容库/工作流出片(可乐)` → `修字体超时 + 60s 内容升级(衔接/详细提示词)` →
`架构决策文档(创作 vs 生产分离)` → `TYPE=schema+blueprint 耦合文档` → `音乐上传 key 按文件名`。
工作树干净。可乐那条 60s 成片与旧内容/工作流仍在 DB(可清理或忽略)。
