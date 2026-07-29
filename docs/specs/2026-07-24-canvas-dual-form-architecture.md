# Canvas 双形态架构设计（Canvas Dual-Form Architecture）

> 日期：2026-07-24
> 状态：**设计对齐完成，尚未落地代码**（这是重构蓝图，后续分阶段实现）
> 起因：深入研究 [LibTV](https://ai-bot.cn/sites/73776.html)（LiblibAI 的「无限画布 + 节点 + 人/Agent 双入口」视频创作平台）后，对产品形态做的一次根本性重新设计。
> 相关：用户与 ChatGPT 的原始思考 [../refactor.md](../refactor.md)；被本文**部分取代**的旧核心原则 [2026-07-20-authoring-vs-production-split.md](2026-07-20-authoring-vs-production-split.md)。

---

## 0. 一句话

**一个画布 = 一个项目，画布是主体，Agent 是侧边辅助。产品分成两种彼此独立的形态——「创作型画布」（人在环、追质量，节点内用 LangGraph 编排）和「生产型管线」（无人值守、追效率，用 DAG 或定制 Agent）。两种形态除了共享一个素材库，其余全部各自独立开发。**

---

## 1. 为什么要重构

现有架构（见旧 spec）把系统分成两层：**Agent（设计时起草）→ 内容库（人审关卡）→ 哑工作流（确定性执行，零 Agent 节点）**。这个「authoring vs production」的直觉是对的，但落地形态有三个问题：

1. **工作流是用户可见的一等概念，且要用户/Agent 去「搭图」**。可 DAG 是无环、一次过的调度器——它**出不了稳定的高质量创意结果**（单次生成方差太大，没有自我校验/反思的能力）。
2. **三张皮**：`chat`（Agent）/ `workflow`（DAG 画布）/ `assets`（内容库）是分开的页面，内容库对象与工作流节点是两个割裂的东西。
3. **一个 project 里有多个画布 + 多个 Agent 对话**，主次不清——到底谁是创作主体？

参照 LibTV 已被验证的交互，结论是：**把「工作流/编排」从产品顶层下沉进节点内部；把画布升级为项目主体；并且承认「创意」和「量产」是两种不该硬凑在一套架构里的产品形态。**

---

## 2. 核心决策

### 2.1 Project = 一个画布（1:1），画布是主体

- 一个项目就是一张画布。画布上摆放**节点**，节点承载项目状态与能力。
- **Agent 退居侧边**，是 copilot：帮用户新建节点、调节点内部数据（如「新建文本节点，让 Agent 写一版剧本」）。**Agent 不再是搭图/跑图的中枢**。
- 废弃现有的「一个 project → 多个画布 + 多个 chat 对话」模型。
- UI 从 tab 式（chat/workflow/assets/…）→ **画布为主体 + Agent 侧边栏**。

### 2.2 两种产品形态，彼此独立

| | **创作型画布** Creative | **生产型管线** Production |
|---|---|---|
| 目标 | 质量 > 效率 | 效率 > 质量 |
| 人的角色 | 人在环，逐步 review / iterate | 无人值守，自主跑完 |
| 形态 | 无限画布 + 节点 + Agent 侧边 | 稳定管线：剧本→生图→视频→发布 |
| 分镜 | **有**（脚本节点核心） | **砍掉**（更关心工具数据 / 文案） |
| 例子 | AI 电影 / 短剧 / MV / 广告 TVC | HyperFrame 营销号 / 图文视频 / 矩阵号 |
| 编排 | 节点内 **LangGraph**（带反思回环 + 人审 interrupt） | **DAG（现有引擎）或定制 Agent**（后期再定） |

建项目时先选形态，决定走哪条线。

### 2.3 区分的边界：**除了素材库，其余全部区分**

- **唯一共享层 = 素材库**：角色/场景/道具定妆图、生成的媒体、licensed 音频等**可复用资产**。两种形态都从它取、往它存。（范围——项目级 or 用户级——待定，倾向可跨项目复用的资产层。）
- **其余全部各自独立开发**：节点实现、编排 runtime、执行/引擎、数据模型、UI、Agent，两种形态**不共用、不为复用而耦合**。
- 底层第三方 SDK（Evolink 的 HTTP client、模型注册表）是**外部依赖库**，两侧各自的节点分别调用它——这不算「共享层」，只是共同依赖。

> 设计意图：两条线**共享「素材」，但各有各的「大脑 / 手 / 脸」**，互不牵制。一侧改动不波及另一侧。

### 2.4 节点：一个一个独立开发

- 「工作流」作为用户可见的一等概念**在创作型侧删除**，编排下沉进节点内部（refactor.md §8 的「Workflow→Node→Agent」翻转）。
- **每个节点独立开发**：一个节点 = 一个自包含单元，有自己的内部数据、内部实现、对外契约。**节点内部到底是三段式向导、多 Agent 编排还是子工作流，由我们逐个决定**，对外不可见。

### 2.5 「内容库 / ContentObject」不再是一等概念

- 它降级为**脚本节点的内部中间数据（state）**，不是全局单一真源。
- 现有 `film` schema 要**重新设计**（见 §5.3）。之前对 `upsert_content` 做的「增量合并」修复，本质是「写脚本节点内部 state」，不是「写全局内容库」。

---

## 3. 创作型画布（Creative Canvas）

### 3.1 交互

无限画布上摆放少数几种**语义节点**：文本节点、脚本节点、（可选）分镜图节点、视频节点…。节点之间的连线是**数据引用 / 血缘**，不是调度依赖，也不需要用户「搭」——随引用自然形成。Agent 在侧边辅助建节点、填数据。

生成是**节点级操作**：逐个生成、批量生成都支持。

### 3.2 底层的「引用 / 血缘」（幕后，不叫 workflow，不暴露给用户）

节点间的引用关系需要一个幕后数据结构，用来支撑两件事：

1. **失效传播（dirty）**：改了上游（如某角色定妆图）→ 引用它的下游（分镜、提示词、视频）自动标记「待更新 / stale」。LibTV 已用一个状态标签实现（截图里镜头改了运镜，其「最终提示词」立刻变「⏱ 待更新」）。
2. **批量生成的先后**：批量时得先有提示词、再有视频。

---

## 4. 节点对外契约（所有节点统一，内部自由）

正因为节点内部实现自由，**对外的壳必须统一**，否则画布放不下、Agent 调不了、连线连不上。契约四样：

- **内部数据 state（+ schema）**：声明出来，供 Agent 感知与编辑。
- **对外可引用的输出（端口）**：供下游节点引用（用**稳定 id 的 `@语义名`**，不用脆弱的 `@图片N`）。
- **一组 actions**：节点能被触发的动作，**同时给 UI 按钮和侧边 Agent 用**（这就是 LibTV 的「Skill 接口」）。
- **视图**：画布卡片视图 + 展开视图（表格 / 向导）。

内部三段式 / 多 Agent / 子工作流，都只是这些 action 的实现细节。

---

## 5. 脚本节点详解（创作型的第一个、也是最核心的节点）

脚本节点是一个「胖节点」：端到端承载**确认镜头 → 准备资产 → 合成提示词**三段，逼近 LibTV 已验证的形态。

### 5.1 三段式（step machine）

1. **确认镜头**：剧本 → 扁平分镜脚本 + 抽取角色/场景/道具实体（并在画面描述里高亮）。
2. **准备资产**：为每个角色/场景/道具生成多视图定妆图（一致性锚），有「全局风格」贯穿。可单独重生、可覆盖。
3. **合成提示词**：为每个分镜合成**双提示词**——分镜提示词（首帧生图）+ 视频运动提示词（图生视频，附内置「参考图使用规则」）。可单镜重合成、可一键全部。

> **扁平分镜**：一个「分镜」= 一次生视频调用（6–8s），一套字段（景别/构图/运镜/时长/画面描述/对白/音效）。**废弃旧的「分镜组 → 组内 shots」两层结构。**

### 5.2 内部编排 = LangGraph 带反思回环（质量的来源）

三段中，**第一段**（剧本→分镜）**不能用一次过的 DAG**，必须用有状态、带环的图（LangGraph 式）。DAG 缺的四样正是稳定高质量的来源：**共享 State / 条件路由 / 反思回环（generate→critique→revise）/ 中断 interrupt**。

第一段的状态图（标出环）：

```
START
 → understand_story ────────────────► state.story（logline/幕结构/情绪曲线/节拍）
 → extract_entities ∥ set_style ─────► state.assets(骨架) / state.style
 → direct_shots ─────────────────────► state.shots（扁平分镜）
 → critique_shots  （景别节奏? 运镜合理? 连续性? @引用都存在?）
        │
        ├─ 分镜不达标 & 次数<N ─────► revise_shots ──► 回到 critique_shots     ← 反思环①
        ├─ @引用了没抽到的实体 ─────► extract_entities(补抽) ──► 回到 direct_shots ← 补料环②
        └─ 通过 ─► INTERRUPT（暂停等人审）─► 人改 ─► dirty 传播，只重跑受影响分镜
```

第二段（资产）、第三段（提示词）以 **fan-out** 为主（每个资产/每个分镜一条支线，可并行、可单独重跑），无环部分可用更轻的编排。

> **诚实边界**：编排给的是「稳定 + 自我修正的骨架」，不是质量本身。质量还要靠：节点内的 prompt 工艺（shortfilm / visual skill）、critique 的评分标准（rubric）够专业、模型够强。

### 5.3 重设计后的 state schema（骨架）

```
ScriptNodeState {
  title, logline
  style: { 题材美学, 色调影调, 机身镜头帧率, 负面词 }
  assets: {
    characters[]: { id, name, 设定{身份/性别/年龄/身高/形态/声音}, refImages: media[], keyframePrompt, dirty }
    scenes[]:     { id, name, 设定{地点/尺度/氛围},               refImages: media[], keyframePrompt, dirty }
    props[]:      { id, name, 设定{形状/结构},                     refImages: media[], keyframePrompt, dirty }
  }
  shots[]: {                         // 扁平！一个分镜 = 一次生视频
    index, durationSec, shotSize, composition, cameraMove, lighting, dialogue, sfx,
    description, refs: [assetId],    // @引用用稳定 id
    storyboardPrompt, motionPrompt,  // 双提示词
    video: media, status: draft|ready|stale
  }
}
```

旧 `film` schema 四处不合理，已在新设计里修正：① 两层分镜组 → 扁平；② `@图片N`（顺序一变错位）→ `assetId`；③ 提示词不落库（靠生产时才编译，人审不到）→ 双提示词落 state；④ 无 scenes/props、无 dirty 状态 → 补上。

---

## 6. 生产型管线（Production Pipeline）

> ⚠️ **本节的编排结论已被取代**（2026-07-29）。当时写「用现有 DAG 引擎」——那套拖拽式 DAG 引擎已删除，生产管线改为 **LangGraph + Remotion**。最新设计见 [2026-07-29-production-pipeline-design.md](2026-07-29-production-pipeline-design.md)。下面几条的**产品定位仍然成立**，只有编排选型作废。

- **稳定自动管线**：剧本 → 生图 → 视频 → 发布，无人值守自主跑完。
- **砍掉分镜步骤**，更关心工具数据 / 文案。
- 场景：HyperFrame 类营销号、图文视频、矩阵号——市面上大量「不断运行一套 Agent / 工作流」的 AI 账号。
- **编排：DAG（现有引擎）或定制 Agent，后期再定。** 现有自研 DAG 引擎本就为「稳定、可复现、可观测、无人值守」设计，正好是这条线的现成底座。

---

## 7. 现有代码资产的去向（各得其所，不浪费）

| 现有资产 | 去向 |
|---|---|
| 自研 DAG 引擎 [lib/workflow/engine](../../lib/workflow/engine/) | → **生产型管线**的底座（保留） |
| LangGraph（新引入） | → **创作型**脚本节点内部编排（反思回环 + interrupt） |
| 节点 `execute` 执行逻辑（生图/生视频/TTS，[lib/workflow/nodes](../../lib/workflow/nodes/)） | 逻辑可参考，但**两侧各自的节点独立实现**（除素材库外全部区分） |
| Evolink client + 模型注册表 [lib/ai](../../lib/ai/) | 外部依赖库，两侧共同依赖（非共享层） |
| 内容库 `ContentObject` + `film` TYPE | 降级为脚本节点 state，schema 重设计 |
| React Flow 画布 | 创作型画布的视图基础（改造） |
| chat Agent [lib/agent](../../lib/agent/) | 降级为画布侧边 copilot |
| 素材库 / assets | **唯一共享层**，两种形态共用 |

---

## 8. 技术选型

- **LangGraph.js** 作为创作型编排 runtime（原生 state / cycle / conditional / checkpoint / **interrupt**，interrupt 天然匹配「随时打断」）。
- ⚠️ **打包风险**：LangGraph 偏 Node，直接塞进 Next 请求路径可能撞 Turbopack 打包坑（参照 Remotion 的教训 [[remotion-render-out-of-process]]）。倾向**独立 runtime / 进程**跑，隔离干净。
- 数据模型：`project` 与 `canvas` 从 1:多 改成 1:1；项目要带「形态」字段（creative / production）。

---

## 9. 分阶段路线（详见 [../refactor-todo.md](../refactor-todo.md)）

技术风险从高到低排——**先验证最不确定的**：

1. **验证创作型编排能不能出质量**（最高风险）：LangGraph.js 原型跑脚本节点第一段（剧本→扁平分镜，带反思回环 + interrupt），拿「流浪者:最后防线」剧本试，对比 LibTV 截图。
2. 补齐脚本节点第二、三段（资产 fan-out、双提示词编译）。
3. 数据模型 + 页面重构（project=canvas、画布主体 + Agent 侧边）。
4. 节点体系逐个开发（文本/脚本/视频…）。
5. 生产型管线单独立项（DAG or 定制 Agent，届时再定）。

---

## 10. 开放问题（待定）

- 素材库范围：项目级 or 用户级可复用？
- 脚本节点边界：胖节点端到端（倾向）vs 拆成脚本/资产/视频多个瘦节点？
- 生产型管线：DAG vs 定制 Agent。
- LangGraph runtime 部署：独立进程 vs Next 内。
- 两种形态在 UI/入口上如何呈现（同一入口选形态 vs 两个入口）。
