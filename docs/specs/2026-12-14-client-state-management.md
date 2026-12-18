# OpenTV 前端状态管理

2026-12-14 · 已确定创意画布采用 Zustand 完全受控模式管理节点和连线。项目级使用范围待定。

## 选型建议

跨组件共享、由多个入口修改、需要分开订阅的客户端业务状态，优先采用 Zustand。按业务生命周期创建实例。单个组件可以独立管理的状态使用 React 本地状态，服务端数据由原有页面或请求逻辑管理。

## 模块边界

| 模块 | 状态归属 |
| --- | --- |
| [创意画布](../../components/canvas/infinite-canvas.tsx) | 按 projectId 创建画布 Store，持有受控 nodes、edges 和业务操作。选中 ID 从选中变化派生。React Flow 负责手势和测量，节点内弹窗由组件管理 |
| [分镜](../../components/canvas/nodes/storyboard-store.ts) | 现有外部 Store 负责分镜记录、生成状态和轮询。画布节点通过绑定 ID 消费记录，避免重复保存业务数据 |
| [生产工作流](../../components/workflow/workflow-workspace.tsx) | 保留现有实现。若预览、时间线、Agent 需要共同修改选中场景或片段，可按集创建编辑 Store。节目设置与单集编辑的生命周期分开，沿用 useEditSession 的保存职责 |
| [工作台](../../app/(app)/workspace/page.tsx) | 服务端根据会话和当前组织查询项目。列表继续由页面提供，局部弹窗和输入保留在组件内 |

## 画布决策：节点和连线完全受控

Zustand 持有唯一可写的业务图。页面初始图只用于创建 Store，React Flow 始终接收 nodes 和 edges。移除画布入口的 useNodesState 和 useEdgesState。平移、缩放、手势和节点测量继续由 React Flow 处理。

- 用户拖动、选择、删除时，onNodesChange 和 onEdgesChange 将变化交给 Store，分别用 applyNodeChanges 和 applyEdgeChanges 应用到最新数组。新建连线由 onConnect 调用连线动作。
- 工具栏、节点编辑器和 Agent 通过 Store 动作修改业务图。同一次操作只提交一次，避免同时调用实例写入方法和 Store 动作。
- React Flow 根据更新后的数组渲染。画布定位、坐标转换和视野适配继续使用 React Flow 实例方法。

在画布入口用 createStore 创建实例，Context 传递稳定引用。项目切换时重建实例并清理该项目的订阅。视图订阅图数组，工具栏订阅动作，Agent 面板只订阅所需选择信息。业务写入统一经过画布动作或受控变化回调，同一次变更只应用一次。

## 画布 Store 设计

每个项目画布创建一个 Store，按职责组织动作。图和选中信息需要一起更新，放在同一个图模块。保存指示器独立订阅保存状态。暂时只有组件自己使用的面板开关和弹窗留在组件中。

### 数据结构与订阅

- nodes 和 edges 使用有序数组，直接传给 React Flow。脚本建组保留父节点先于子节点的顺序。单次批量操作需要多次按 ID 查找时，局部构建 Map，避免长期维护第二份索引。
- selectedNodeIds 是只读派生值。初始化、选择变化、增删和替换节点时同步更新。纯位置变化复用原数组引用，选中 ID 和顺序未变时也复用原引用。没有单独写入选中 ID 的动作。
- 图视图订阅 nodes 和 edges。Agent 在自己的组件边界订阅 selectedNodeIds，工具栏只订阅动作。把面板移出订阅整图的父组件或使用 memo 隔离父级渲染。节点只消费自身数据和必要的上游数据。

### 动作与写入顺序

| 入口 | 动作 | 约定 |
| --- | --- | --- |
| React Flow | onNodesChange、onEdgesChange、onConnect | 应用到当前状态，保留现有连线校验、flow 类型和 zIndex |
| 工具栏、脚本建组、Agent | insertGraph | 一次 set 追加有序节点与关联边，支持单节点 |
| 文本、媒体、生成回填 | updateNodeData | 按 ID 合并最新 data，仅替换目标节点。异步结果返回时节点已删除则忽略 |
| 节点拖出分组 | detachNode | 同次更新绝对位置并清除 parentId 和 extent |
| 业务删除 | removeNode | 一次更新节点、关联边和选中信息，沿用现有分组删除规则 |

组件调用具名动作。异步请求在业务逻辑中执行，完成后对发起请求的项目 Store 提交结果。动作通过函数式 set 读取最新图，保留无关节点和边的对象引用。迁移时按入口逐个替换实例写入方法，保留坐标转换、视口控制等实例调用。

参考 [React Flow 状态管理](https://reactflow.dev/learn/advanced-use/state-management)和[渲染性能建议](https://reactflow.dev/learn/advanced-use/performance)。

## 受控画布实现与验收

[项目 Store](../../components/canvas/store/canvas-store.ts) 持有项目标识、共享面板状态、图动作和保存状态。[画布视图](../../components/canvas/canvas-viewport.tsx) 独立订阅节点和连线。Agent 引用选择通过面板自身订阅更新。拖动侧栏的瞬时状态留在组件，松手时记忆宽度。

[保存逻辑](../../components/canvas/store/use-canvas-save.ts) 订阅图数组变化，沿用 800ms 防抖和整图 PUT。请求串行执行，遇到 409 停写并提示刷新。分镜缓存独立。

- [x] 工具栏、节点、Agent 契约和生成回填共用图动作。
- [x] Store 测试覆盖批量插入、脱组、删除、项目隔离和延迟回填。
- [x] React Profiler 验证连续 20 次位置更新没有触发只订阅选中 ID 的测试组件提交，取消选中后提交一次。
- [x] 模拟慢请求验证新版本补存与冲突停写。独立 Chrome 环境验证文本节点创建、拖动、坐标保存与项目切换，使用模拟接口。
