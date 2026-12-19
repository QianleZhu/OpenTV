# 看懂 Zustand：拖动一个节点，为什么右边的 Agent 也要跟着更新？

> 我在 OpenTV 的创意画布上选中了两张分镜图，准备让右边的 Agent 比较一下构图。第二张图挡住了连线，我把它往右挪了一点。
>
> 图片的位置变了，选中的还是那两张图。那右边的 Agent 有什么需要更新的？

我原本以为，既然项目用了 Context，多半是把整张画布塞进了 Context。翻开代码才发现，里面只有一个 `projectId`。

更有意思的是，换成 Zustand 以后，Context 还在，React Flow 也一直都是受控的。那这次到底改了什么？

## 一、顺着一次拖动往下看

在提交 `877fd86` 里，画布入口的代码大致长这样。省略了和拖动无关的属性。

~~~tsx
const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

const selectedNodeIds = useMemo(
  () => nodes.filter((n) => n.selected).map((n) => n.id),
  [nodes],
)

return (
  <CanvasContext.Provider value={{ projectId }}>
    <ReactFlow nodes={nodes} edges={edges}
      onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} />
    <CanvasAgentPanel selectedNodeIds={selectedNodeIds} />
  </CanvasContext.Provider>
)
~~~

拖动时，React Flow 通过 `onNodesChange` 告诉外层组件，某个节点的位置变了。外层更新 `nodes`，再把新数组传回 React Flow。这就是受控模式。

问题出在旁边那段看起来已经优化过的 `useMemo`。

假设选中了 A 和 B，把 B 从 x=100 拖到 x=200。为了更新 B 的坐标，`nodes` 换了一个数组。`useMemo` 看到依赖变了，又把整张图过滤了一遍，得到一份新的选中列表。

~~~ts
const before = ["A", "B"]
const after = ["A", "B"]

Object.is(before, after) // false
~~~

人看的是两个 ID，React 比较的是两个数组的引用。就算给 Agent 面板包一层 `memo`，这个属性也已经变了。

再看 Context。每次执行 `value={{ projectId }}` 都会创建新对象。即便项目 ID 没变，读取它的媒体节点、脚本节点也会收到 Context 更新。

这两处可以分别修。给 Provider 的值做缓存，把选中列表的计算移到选择变化时。**如果需求到这里就结束，我会直接改这两处。**

## 二、让我决定引入 Zustand 的，是另外两个入口

一个入口是脚本节点。生成一组分镜时，要先创建组壳，把子节点挂到组壳下，再把引用关系连起来。原来的代码最后分别调用 `addNodes(nodes)` 和 `addEdges(edges)`。

另一个入口是 Agent。用户说“把第二张图的提示词改成雨夜”，Agent 面板找到对应节点，调用节点契约的 `applyUpdate`，再通过 React Flow 实例的 `updateNodeData` 写回。

加上工具栏直接用的 `setNodes`，同一张图已经有好几种改法。它们都能工作。麻烦在于，如果我想知道“一次建组到底改动了哪些节点和边”，就得去看调用方怎样把这些操作拼起来。React 能合并渲染，也不会替我定义哪几次修改算一次建组。

我想把两个问题放在一起解决。

- **谁能改图？** 工具栏、脚本节点和 Agent 都能改，但相同的修改应该共用一份实现。
- **谁需要知道图变了？** 画布要知道 B 的位置，Agent 的选择列表只关心选中了谁，保存逻辑需要拿到最新的节点和边。

Zustand 刚好可以把写入动作和读取时的订阅分开。

## 三、把图交给 Store，Context 还负责什么？

在 `bd042ed` 里，[画布入口](../components/canvas/infinite-canvas.tsx)给每个项目创建自己的 Store。

~~~tsx
// 同一项目沿用这份实例，切换项目时由外层的 key 触发重建。
function CanvasProvider(props: CanvasProject) {
  const [store] = useState(() => createCanvasStore(props))
  return (
    <CanvasContext.Provider value={store}>
      <ReactFlowProvider>
        <CanvasInner />
      </ReactFlowProvider>
    </CanvasContext.Provider>
  )
}
~~~

这里还有个 `useState`。它保存的是 Store 实例。拖动 B 时，Store 里的状态会变，传给 Context 的实例引用保持不变。

[useCanvasStore](../components/canvas/canvas-context.tsx) 内部只做两件事。先用 `useContext` 找到当前画布的 Store，再把它和选择器交给 Zustand 的 `useStore`。

~~~ts
// 画布视图需要最新的位置。
const nodes = useCanvasStore(s => s.nodes)

// Agent 面板关心当前选中了谁。
const selectedNodeIds = useCanvasStore(s => s.selectedNodeIds)

// 工具栏只需要一组稳定的操作方法。
const { insertGraph } = useCanvasStore(s => s.graph)
~~~

这里的“全局”有个范围，就是当前打开的画布。切换项目时，外层的 `key={props.projectId}` 会让 React 创建新实例。即使两个项目碰巧有同名节点，也各自维护自己的选择和版本。

## 四、Zustand 怎么知道 Agent 不需要更新？

它其实不知道节点位置和 Agent 有什么关系。项目安装的 Zustand 4.5.7 通过 `useSyncExternalStoreWithSelector` 接入 React。Store 通知订阅者后，选择器有机会重新执行。默认情况下，React 根据选取结果的引用和值判断这次订阅是否需要触发更新。

如果把原来的写法直接搬过来，问题依旧存在。

~~~ts
// 每次执行都会生成新数组。
const ids = useCanvasStore(s =>
  s.nodes.filter(n => n.selected).map(n => n.id)
)
~~~

所以这次重构最关键的几行在 [canvas-store.ts](../components/canvas/store/canvas-store.ts)。

~~~ts
// 一批变化里只要混有选择或结构变化，就重新核对选中列表。
onNodesChange: changes => set(state => {
  const nodes = applyNodeChanges(changes, state.nodes)
  const keep = changes.every(c =>
    c.type === "position" || c.type === "dimensions"
  )
  return {
    nodes,
    selectedNodeIds: keep
      ? state.selectedNodeIds
      : selection(nodes, state.selectedNodeIds),
  }
}),
~~~

现在再拖一次 B。

| 操作 | 画布拿到的 nodes | Agent 拿到的 selectedNodeIds |
|---|---|---|
| 把 B 往右拖 | 新数组 | 沿用原来的数组 |
| 新增未选中的 C | 新数组 | 核对 ID 和顺序后复用原数组 |
| 取消选中 B | 新数组 | 新数组，只剩 A |

把选中 ID 存下来也有代价。删除节点、替换节点、批量建组时都得照顾它。所以它只能由图动作派生，组件没有单独的 `setSelectedNodeIds` 可以调用。

另外，选择器只能避免这条订阅引起的更新。假如共同的父组件还订阅着全部节点，父组件依然会跟着拖动执行。现在图数组由独立的 [CanvasViewport](../components/canvas/canvas-viewport.tsx) 订阅，外层判断空画布只读取 `!s.nodes.length`。从 10 个节点增加到 11 个，外层得到的仍然是 `false`。

## 五、Agent 改节点时，为什么还看得到 rf？

打开 [CanvasAgentPanel](../components/canvas/canvas-agent-panel.tsx)，有一行很容易看漏。

~~~ts
const rf = useCanvasStore(s => s.graph)
~~~

变量还叫 `rf`，来源已经换了。原来的[节点契约](../components/canvas/nodes/agent-contract.ts)只要求三个方法，`getNode`、`getEdges` 和 `updateNodeData`。现在 Store 提供相同的能力，节点契约照旧处理“文本节点怎么改正文”“图片节点能改哪些参数”。

这也解释了为什么订阅一个稳定的动作对象仍然能读到最新节点。调用 `getNode(id)` 时，方法内部才执行 `get().nodes.find(...)`。假设生成图片的十秒里，我改了节点标题，结果返回时只把 URL 合并到当下的节点数据里，新标题会保留。节点已经删掉就跳过这次写入。

脚本节点的建组也变得明确了。一次 `insertGraph(nodes, edges)` 在同一次 `set` 里更新节点和连线。订阅者看到的是这一批完整的图变化。这里保证的是前端 Store 的一次发布，数据库保存有自己的时机。

| 场景 | 引入前 | 引入后 |
|---|---|---|
| 图数据由谁持有 | 入口组件的 React Flow Hooks | 项目级 Store |
| 选择如何传给 Agent | 父组件过滤节点后传 Props | 面板订阅选中 ID |
| 脚本批量建图 | 分别调用添加节点和边的方法 | 一次调用 insertGraph |
| Agent 写回 | 调用 React Flow 实例 | 调用 Store 图动作 |
| 自动保存 | 入口组件的 Effect 依赖图数组 | 独立 Hook 订阅图数组变化 |

## 六、还有哪些选法？

这次选型时，我更在意一个具体问题。要让脚本节点一次提交一组图变化，又让 Agent 只订阅选中 ID，需要自己维护多少额外代码？

| 方案 | 放在 OpenTV 里会怎么做 | 这次的取舍 |
|---|---|---|
| useReducer + Context | 用 reducer 统一建组、删除、更新，再拆分图、选择和动作 Context | 可以做。随着订阅粒度增加，需要自己安排 Provider 和引用复用 |
| 继续用 React Flow 实例 | 通过实例操作图，用 React Flow 的选择器读取内部状态 | 如果只有画布交互，我会保留它。现在还希望脱离画布组件测试 Agent 写入、批量建图和保存订阅 |
| Redux Toolkit | 用 slice、action 和 selector 管理图，监听动作处理副作用 | 同样能满足需求。若团队已有 Redux 体系，沿用很合理。当前项目没有这套基础，现有契约直接接一组方法更顺手 |
| Jotai | 把节点、边、选择拆成原子，通过写入原子完成建组 | 适合细粒度依赖。当前受控视图直接消费有序数组，按节点拆原子还要处理顺序、删除和数组组装 |
| 自建外部 Store | 用 useSyncExternalStore 接入订阅 | 项目里的[分镜缓存](../components/canvas/nodes/storyboard-store.ts)已有类似实现。给整张图再写一套选择器和订阅管理，收益有限 |

Zustand 在这里的优势很具体。同一个 Store，React 组件可以用选择器，Agent 契约可以拿动作，保存逻辑可以直接 `subscribe`，测试可以调用 `getState()`。几种用法都围绕同一份图数据。

## 七、拖动 20 次，怎么验证右边没跟着更新？

[回归测试](../components/canvas/store/canvas-store.test.tsx)里有个小实验。挂载一个只展示选中 ID 的组件，用 React Profiler 记录提交次数。清掉首次挂载记录后，分别提交 20 次位置变化，再取消选中。

| 操作 | 选择组件的新增提交次数 |
|---|---:|
| 连续 20 次位置变化 | 0 |
| 取消选中 | 1 |

第二个数字跟第一个一样重要。如果订阅断了，拖动时也会得到 0。取消选中后组件更新一次，才说明它能收到自己关心的变化。

在项目根目录可以单独运行这个用例。

~~~sh
npm test -- components/canvas/store/canvas-store.test.tsx -t "连续拖动"
~~~

### 测量边界

这个实验测量的是选择订阅组件的 React 提交次数。完整 Agent 面板还会因为流式消息、输入和附件更新。整张画布的帧率、媒体解码和网络开销需要另外测量。[保存逻辑](../components/canvas/store/use-canvas-save.ts)仍然通过 PUT 上传整图，选择器节省的渲染工作也不会缩小请求体。

回到开头那两张分镜图。我拖动 B 时，画布需要知道它现在在哪，保存逻辑需要知道图变了。等我取消选中 B，Agent 才需要把它从引用列表里拿掉。把这三句话写清楚，Store 里该放什么、每个组件该订阅什么，也就很容易决定了。
