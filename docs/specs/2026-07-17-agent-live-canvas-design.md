# Agent 实时搭建画布 — 设计 (v1)

- 日期:2026-07-17
- 状态:已定方案,待实现
- 相关:[[live-canvas-building-goal]](../../CLAUDE.md 之外的项目记忆);Agent 模块 v1(docs/specs/2026-07-16-agent-module-v1-design.md)

## 目标 / 定位

面向**创作者**(非提示词工程师)。规划 Agent 的核心价值 = 把一句模糊想法变成「内容 + 一张能跑的工作流画布」。差异化体验 = **边聊边看画布实时搭出来**(v0.app 式:左聊天、右产物)。重心是「意图→画布」的转化质量 + 这个实时体验,而不是给用户一堆 LLM 旋钮。

## 交互 / 布局:渐进式分屏

- **默认全屏聊天**——搭画布之前,让用户专注对话(现状即可)。
- **触发分屏**:Agent 调用搭图工具(`instantiate_workflow_preset` / `build_workflow`)成功 → 记住 `activeWorkflowId` → 聊天**动画收缩到左栏**(约 40%,`min` ~380px),右侧**画布面板滑入**(约 60%)。
- **手动开关**:也可手动折叠/展开(折叠回全屏聊天);有活动工作流时给一个「查看画布」入口。
- **跟随**:Agent 更新同一工作流或新建另一个 → 右侧切到最新的 `activeWorkflowId`。
- **列结构**:`[ProjectRail | 聊天 | 画布]`。
- **窄屏**:画布改**全屏覆盖 / 切换**,不硬塞三栏。

## 右侧面板:嵌真编辑器 + 瘦身模式

复用 `components/project/workflow-editor.tsx`(已确认可嵌:props 驱动 `projectId/workflowId/workflows/initialGraph/initialRun`,自带 `ReactFlowProvider`,改动经现有 PUT **自动保存**)。

- 给 `WorkflowEditor` 加 `embedded?: boolean`:开启后**隐藏部分 chrome**(运行历史、工作流切换器等),保留 **画布 + 连线 + 节点配置 + 小地图 + 保存指示**。窄面板更清爽,但仍**可编辑、可跑、边聊边改**(v0 高光)。
- 完整体验(运行历史/切换器)仍在独立 `/workflow` 页;面板给「打开完整编辑器」入口跳过去。

## 数据流

1. Agent 搭图工具已返回 `{ workflowId, name, nodeCount }`(无需改工具)。
2. 聊天页监听工具结果(工具卡 / `onData`)→ `setActiveWorkflowId(workflowId)`。
3. **新增** `GET /api/projects/[id]/workflow?w=<id>` → `{ workflowId, workflows, graph, initialRun }`(复用 `resolveWorkflowSelection` + 最新 run 查询;现在该路由只有 PUT)。
4. 面板据此渲染 `<WorkflowEditor embedded key={workflowId} ... />`;`key` 换即重挂,从新图初始化。

## 「节点长出来」动画

- **v1**:节点挂载时**错峰入场**(在 `workflow-node` 的 `CatalogNode` 上做:opacity/scale 淡入 + stagger),面板首次渲染该图时依次浮现——视觉即「Agent 刚搭出来」。用一个「刚构建」标记把 `/workflow` 页的每次加载排除(或做成很轻的常驻入场)。
- **v2(后续)**:改 Agent **分步吐节点/图增量**,做真正的逐节点构建。

## 持久化 / 状态

- 画布改动:`WorkflowEditor` 自动保存(现有 PUT),嵌入面板同样生效。
- 面板开合、`activeWorkflowId`:先内存态;可选记住(不阻塞 v1)。

## 非目标(v1 不做)

- 真增量逐节点构建(v2)。
- 面板内的运行历史/多工作流切换(去完整页)。
- 移动端的精细分屏(先全屏覆盖)。

## 实现切片(按序,各自可验证)

1. **后端 GET 端点**:`GET /api/projects/[id]/workflow?w=` 返回面板所需数据(复用 resolveWorkflowSelection)。+ 轻量测试。
2. **WorkflowEditor `embedded` 瘦身模式**:加 prop,条件隐藏 chrome;`/workflow` 页行为不变。
3. **聊天分屏布局**:`activeWorkflowId` 态 + 左聊天/右画布分屏 + 过渡动画 + 折叠开关 + 窄屏覆盖。
4. **接线**:工具结果 → activeWorkflowId → 拉数据 → 渲染 embedded 编辑器;跟随更新。
5. **入场动画**:CatalogNode 挂载错峰入场(gated)。

> 网络说明:除「让 Agent 真的现场搭一张图」需要 Evolink 外,面板/布局/端点都能用**已有工作流**在本地验证。
