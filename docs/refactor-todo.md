# Canvas 双形态重构 · TODO / 路线

> 本文是**重构路线的活文档**。架构设计见 [specs/2026-07-24-canvas-dual-form-architecture.md](specs/2026-07-24-canvas-dual-form-architecture.md)。
> 旧的现状清单见 [features-and-todo.md](features-and-todo.md)(记录重构前代码里有什么)。
> 原则:**技术风险从高到低做——先验证最不确定的**;文档已先行,代码后续慢慢来。
> 最后更新:2026-07-24

---

## 阶段 0 · 文档固化 ✅（2026-07-24）

- [x] 架构 spec:`specs/2026-07-24-canvas-dual-form-architecture.md`
- [x] 更新 `CLAUDE.md` 核心架构章节(标注旧模型被取代 + 重构进行中提示)
- [x] 本 TODO 文档
- [x] 记忆:`canvas-dual-form-refactor`(项目方向)

---

## 阶段 1 · 验证「创作型编排能不能出质量」🔥 最高优先 / 最高风险

> 目标:证明我们用 LangGraph 能做出接近 LibTV 截图那种质量的分镜编排。这是整个重构里最不确定的一块,先验证。

- [ ] 选定 LangGraph runtime 部署方式:**独立进程**(倾向,参照 Remotion 隔离)vs Next 内(先决策,见开放问题)
- [ ] 引入 LangGraph.js,搭最小可跑骨架(state / node / conditional edge / checkpoint / interrupt)
- [ ] 实现脚本节点**第一段**状态图:`understand_story → (extract_entities ∥ set_style) → direct_shots → critique_shots`
  - [ ] **反思环①**:`critique_shots` 不达标 → `revise_shots` → 回到 critique(带次数上限防死循环)
  - [ ] **补料环②**:`@引用`了未抽取实体 → 回 `extract_entities` 补抽 → 回 `direct_shots`
  - [ ] `critique` 的评分标准(rubric):景别节奏 / 运镜合理性 / 跨镜连续性 / @引用完整性
  - [ ] 每个生成节点接入 prompt 工艺(shortfilm / seedance skill)
- [ ] **interrupt**:达标后暂停等人审的最小演示
- [ ] 用「流浪者:最后防线」剧本实跑,产出扁平分镜表,对比 LibTV 截图 → 判断质量是否达标
- [ ] 结论评审:LangGraph.js vs 轻量自研 state-graph(若 LangGraph 集成代价过高)

---

## 阶段 2 · 补齐脚本节点第二、三段

- [ ] **第二段 准备资产**:角色/场景/道具 fan-out → 写定妆提示词(visual skill)→ 生多视图定妆图 → 存**素材库**(共享层)
  - [ ] 「覆盖 / 重生」语义;单个资产可独立重生
- [ ] **第三段 合成提示词**:每个分镜 fan-out → 编译**双提示词**(分镜提示词 + 视频运动提示词)
  - [ ] 内置「参考图使用规则」模板(角色只参考形象 / 场景只参考结构 / 道具只参考大小形状)
  - [ ] `@语义名` 引用解析(稳定 assetId)
  - [ ] 单镜重合成 / 一键全部
- [ ] **失效传播(dirty)**:改分镜字段 → 该镜提示词标 stale;改资产 → 引用它的镜标 stale
- [ ] 定稿脚本节点 `state` schema(见 spec §5.3),替换旧 `film` schema

---

## 阶段 3 · 数据模型 + 页面重构

**已完成(2026-07-24 第一步):**
- [x] Project 加 `kind`(canvas/workflow)+ 新建 Canvas 表(1:1);先加不删
- [x] 创建流程选形态(画布默认 / workflow 置灰未开放)
- [x] 新路由 `/canvas/[projectId]`:全屏无限画布(React Flow)+ 右侧可收起 Agent 侧栏(UI 壳)+ anime.js
- [x] 项目入口改跳 `/canvas/[id]`;删除旧 `app/projects/[id]` 整套页面

**待办:**
- [ ] 旧 `components/project/*` 孤儿组件 + 旧数据表分批清理(先加不删的收尾)
- [ ] Canvas 图读写/持久化(视口 + 节点落库到 `Canvas.graph`)
- [ ] 节点对外契约落地:`state schema + 端口 + actions + 视图`(见 spec §4)

**Agent 侧栏(copilot)方向:**
- [x] UI 壳 + 可收起
- [ ] 复用旧模块:**AgentConfig 配置保留、skills(PromptSkill + read_skill)保留**
- [ ] **删掉多数旧工具**(build_workflow / instantiate_workflow_preset / update_workflow / run_workflow / read_workflow / read_run_results + 旧内容库工具)
- [ ] 新增画布 copilot 工具(建节点 / 调节点数据),接后端对话

---

## 阶段 4 · 节点体系逐个开发

> 每个节点独立开发,内部实现自由,对外统一契约。

- [ ] 文本节点(装剧本 / 文案;Agent 可代写)
- [ ] 脚本节点(阶段 1–2 的成果收敛成正式节点)
- [ ] 分镜图节点(单镜精修视图)
- [ ] 视频节点(逐个生成 / 批量生成)
- [ ] 更多能力节点按需加(配音 / BGM / 合成…)

---

## 阶段 5 · 生产型管线(单独立项)

- [ ] 形态定义:剧本→生图→视频→发布,无分镜,关心工具数据 / 文案
- [ ] 编排选型:**DAG(现有引擎)vs 定制 Agent**(届时再定)
- [ ] 复用现有 DAG 引擎作底座(它本就为稳定 / 可复现 / 可观测 / 无人值守设计)
- [ ] HyperFrame 类节点 / 发布节点

---

## 开放问题(需拍板)

- [ ] 素材库范围:项目级 or 用户级可复用?
- [ ] 脚本节点边界:胖节点端到端(倾向)vs 拆多个瘦节点?
- [ ] 生产型管线:DAG vs 定制 Agent
- [ ] LangGraph runtime:独立进程 vs Next 内
- [ ] 两种形态的入口呈现:同一入口选形态 vs 两个独立入口
