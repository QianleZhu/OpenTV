# Inspira · 工作流画布(手动连线)设计

> 状态:已批准
> 日期:2026-07-11
> 范围:ComfyUI 式画布编辑器——类型化端口连线、默认节点、默认工作流、自动保存。
> 关联:[2026-06-29-content-engine-design.md](./2026-06-29-content-engine-design.md)(数据模型与节点目录已落地)。
> 先做人工连线,Agent 搭图(对话 mutate 同一张图)是后续独立迭代。

---

## 1. 已确认的决策

| # | 决策 |
|---|---|
| D1 | 画布用 **React Flow(@xyflow/react)**,自定义节点保留现有卡片视觉 |
| D2 | **单默认工作流**:进入页面时无工作流则自动创建并预置默认图;多工作流管理以后再做 |
| D3 | **自动保存**:防抖 ~1s 写库,右上角显示保存状态 |
| D4 | **多类型多端口是一等公民**:一个节点可同时有多个不同类型的输入与输出(如同时输出 image 和 text);渲染与校验都按「端口」处理,目录中提供真实的多输出节点示例 |

## 2. 连线规则(客户端与服务端共用同一契约)

| 规则 | 状态 |
|---|---|
| 端口类型严格相等才可连(`text→text`) | 已有(`canConnect`) |
| 边引用的节点/端口必须存在 | 已有(`validateGraph`) |
| **一个输入端口最多一条入边**(扇入=1) | 本次加入 `validateGraph` |
| 一个输出端口可连任意多条出边(扇出无限) | 天然允许,文档化 |

客户端拖线时用 `isValidConnection` 实时拦截(类型不符/输入已占用则连不上);
服务端保存时 `validateGraph` 兜底。两端共用 `lib/workflow/node-catalog.ts` 纯函数。

## 3. API

```
PUT /api/projects/[projectId]/workflow   保存 graph:
  组织成员校验 → workflowGraphSchema 解析(400)→ validateGraph(422)→ 更新 graph,version+1
```

读取不走 API:workflow 页是 Server Component,服务端直接 get-or-create
(`lib/workflow/default-workflow.ts` 提供种子图与 get-or-create 逻辑)后把
`{workflowId, graph}` 传给客户端编辑器。

## 4. 默认种子图(刻意演示扇出)

```
灵感入口 ─spec─► 文案 ─text─┬─► 生图 ─image─┬─► 生视频 ─video─┐
                            │               │                 ├─► 剪辑合成 ─video─► 发布
                            └─► 配音 ─audio─┼─────────────────┘
                                            └(image 直连合成)
```

`文案.text` 同时喂生图与配音;`生图.image` 同时喂生视频与合成。
种子图必须通过 `validateGraph`(单元测试锁死,防种子腐烂)。

## 5. 画布组件

- `components/project/workflow-editor.tsx`(client)替换手写画布
- 自定义节点:卡片风格沿用现有 tokens;左列输入 Handle、右列输出 Handle,
  端口显示名称 + 类型色点;连线颜色随源端口类型
- 端口类型五色:text / image / audio / video / structured 各一色(oklch,画布内常量)
- 「添加节点」面板:按结构/功能/扩展三类分组列出目录,点击加到视口中心
- 删除:选中按 Delete/Backspace;`inspiration_input`(灵感入口)不可删
- 平移/缩放/小地图:React Flow 内置控件 + 主题化样式
- 保存状态指示:已保存 / 保存中 / 保存失败(失败保留本地编辑,可重试)

## 6. 节点目录调整

- `generate_video`(生视频)增加第二输出 `cover: image`(首帧封面)——
  多类型多输出的真实示例(D4)
- `asset_input` 本轮以默认 `kind=image` 入图(config 编辑面板是下一轮)

## 7. 边界(本次不做)

- 节点 config 编辑面板(Agent 提示词 / Interface URL / 资产选择)
- 运行按钮与执行引擎;多工作流管理;Agent 对话搭图
- 旧 mock 画布(`workflow-canvas.tsx`、`node-detail-drawer.tsx`)随替换删除;
  `lib/workflow-data.ts` 若仍被其他页面引用则保留文件,仅 workflow 页脱钩

## 8. 测试与验收

- 单元:扇入规则(含合法扇出对照)、种子图通过校验、多输出节点端口解析
- 全量门禁:test / typecheck / lint / build
- 手动 smoke:进入 workflow 页看到种子图 → 拖线(同类型成功、异类型被拒、
  已占用输入被拒、一输出连多输入成功)→ 添加/删除节点 → 自动保存后刷新仍在
