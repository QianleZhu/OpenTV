# Inspira · 内容库(共享产物)设计

> 范围:项目内**共享产物**的数据模型、存储、页面展示,以及工作流如何消费它们。
> 日期:2026-07-14
> 承接并泛化:[2026-06-29-content-engine-design.md](2026-06-29-content-engine-design.md) 里的 `Inspiration` 模型。
> 复用:[2026-07-11-workflow-canvas-design.md](2026-07-11-workflow-canvas-design.md) 的节点/端口规范、
> `lib/workflow/node-spec.ts` 的 `SchemaFieldRow` 递归 schema、`extract` 节点与 `{{}}` 提示词注入。

---

## 1. 背景与问题

工作流画布是一张**通用 DAG**,并不强制以 `inspiration_input` 起头——「纯 prompt → 生图」这类
工作流完全合法。但产品的核心场景要求**跨运行消费共享产物**:Agent(或用户)产出一次内容
(一本小说、一个剧本、一个知识库、一组参考图),多个工作流运行各消费其中一片
(第 1 章一个 run、第 2 章一个 run,或引用某个角色设定)。

难点在于共享产物**高度异构,且内部有集合与交叉引用**:

- 小说 = 一个**章节集**,每章 `{title, summary, prose}`;
- 剧本 = 一个**场景集** + 一个**人物集**,且场景引用人物;
- 图片集 = 一组媒体文件;
- 知识库 = 一组文档。

「取第 3 章」是在集合里索引,「取主角李云」是在另一个集合里按身份查——所以**不能**用
「一张卡 = 一条扁平记录」来建模。同时,考虑到未来面向各类创作者(toC),模型必须足够抽象:
**差异是数据,不是代码**——加一种新内容类型不应该需要改核心代码。

---

## 2. 核心决定(拍板记录)

| 编号 | 决定 | 理由 |
|---|---|---|
| CL1 | 工作流是通用 DAG;`content_input`(泛化自 `inspiration_input`)是**可选**来源节点 | 不是「特殊的灵感工作流」,而是「通用工作流 + 可选的消费共享内容节点」(ComfyUI 范式) |
| CL2 | 共享产物统一建模为 **ContentObject = `kind?` + `schema` + `data`**,schema 驱动 | 一张通用表兼容所有类型;类型是数据不是代码 |
| CL3 | `kind` 采用**混合**策略:对象自带 `schema`(默认走通用渲染);可选「认领」一个已知 `kind` 获得专属渲染器 | 灵活(加类型零成本)+ 渐进式美化(常见类型才写渲染器) |
| CL4 | 工作流**搭建时绑定一个具体 ContentObject**;来源节点把该对象的 schema **快照进节点 config** | 下游据确切 schema 做端口连线与 `{{}}` 注入;零新机制 |
| CL5 | 消费靠**点号路径寻址**(复用 `extract` + 注入);逐项迭代靠运行参数选 index | 「第 5 场台词」= `scenes.4.dialogue`;每章各出一条视频 = 同一工作流跑 N 次 |
| CL6 | 媒体(图片等)走 **Asset 引用**,不内联进 `data` | blob 归资产库,结构归 ContentObject,人物肖像/参考图用 ref 指过去 |
| CL7 | 交叉引用(场景→人物)先**按名字/序号内嵌**,不做关系表 | 早期够用;真正的关系以后再说 |
| CL8 | **D7 不变**:跨集/跨工作流信息只走输入,节点保持纯净;连续性是 item 里的字段 | 保住确定性流水线 |
| CL9 | 先加**手动新建 ContentObject** 的入口验证链路;策划 Agent 真实化后再自动产出 | 产出方(chat Agent)当前仍是 mock |

---

## 3. 数据模型

### 3.1 ContentObject(泛化自 Inspiration)

```prisma
model ContentObject {
  id           String   @id @default(cuid())
  projectId    String
  project      Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  /// 可选类型标签;认领了(如 "novel"/"screenplay")→ 专属渲染器,否则走通用渲染
  kind         String?
  name         String
  description  String?

  /// 字段结构(SchemaFieldRow 树,与节点输出 schema 同一套类型)
  schema       Json
  /// 符合 schema 的内容数据;媒体字段存 Asset 引用而非内联 blob
  data         Json

  createdById  String
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  deletedAt    DateTime?

  runs         WorkflowRun[]
  assets       Asset[]

  @@index([projectId, deletedAt])
}
```

- `schema` 复用 `lib/workflow/node-spec.ts` 的 `SchemaFieldRow[]`(递归:string/number/boolean/array/object/json)。
- 例:
  - 小说 `kind:"novel"` — `{title, chapters:[{title,summary,prose}], characters:[{name,profile}]}`
  - 剧本 `kind:"screenplay"` — `{title, characters:[{name,profile,portrait}], scenes:[{heading,cast,dialogue}]}`
    (`portrait` 是 image 字段,值为 Asset 引用)

### 3.2 与运行/产物的关系

- `WorkflowRun`:`inspirationId` → 泛化为 `contentObjectId String?`(溯源:本次运行消费了哪个对象,
  从绑定的 `content_input` 节点带出);新增 `itemSelector Json?` 记录本次运行选的切片
  (如 `{ path: "chapters", index: 2 }`),支持系列生产按集迭代。二者都是「这次运行吃了什么」的留痕。
- `Asset`:`inspirationId` → `contentObjectId String?`,产物回链到来源内容,便于按集查。
- 现有 `Inspiration` 表**重塑为 ContentObject**(处于早期开发,清空旧数据即可,无需数据兼容)。
  视频系列(强/弱连续)成为 `kind:"series"` 的一种:连续性字段(`hookIn`/`hookOut`)落在 item 的
  schema 里,由产出方填写——不再是表上的固定列。

---

## 4. 来源节点规范:`content_input`

泛化自 `inspiration_input`,是「把持久化共享内容引入图」的可选起点。

**配置(configFields):**

| 字段 | 作用 |
|---|---|
| `contentObjectId` | 绑定的 ContentObject(搭建时选定) |
| `selectorPath` | 可选点号路径:留空=整份文档;`characters.0`=固定片段;`chapters`=集合(配合迭代) |
| `iterate` | 布尔:路径指向数组时,是否按运行参数逐项取 |
| `outputSchema` | **绑定时从对象快照进来的 schema**(见下),驱动输出端口与下游注入 |

**输出端口:** 单个 `output`(structured),`schemaFromConfig: "outputSchema"`。

**关键机制——schema 快照(解决「搭建时下游怎么知道字段」):**

来源节点绑定对象时,前端调 API 取该对象(或 `selectorPath` 所指子路径、或 `iterate` 时的元素)的
schema,**写进节点 config 的 `outputSchema`**。于是:

- `resolveOutputSchema(port, config)` 经 `schemaFromConfig` 原样工作;
- `template-vars` 的注入提示、`extract` 的路径、下游端口连线全部照旧;
- 对象 schema 后续变化 → 重新绑定即可刷新快照。

**零新范式**:来源节点只是把「一份持久化结构化数据」按现有 schema/端口/注入体系喂进管线。

**运行时:** 引擎按绑定的 `contentObjectId` 读对象;`iterate` 时按本次运行的 `itemSelector.index`
取 `data[selectorPath][index]`,否则取 `data[selectorPath]`(或整份 `data`)。触发运行时选定的
对象与切片写入该 run 的 `contentObjectId` / `itemSelector`;产物→Asset 时回链 `contentObjectId`。

---

## 5. 内容库页面

- **入口:** 项目内新增「内容库」页(`projects/[id]/content`,导航名与位置最终定稿时再调),
  列出本项目的 ContentObject 卡片(按 `kind` 分组/标记)。
- **详情渲染:类型渲染器 + 通用兜底**
  - 已认领 `kind` → 注册的专属渲染器(小说=章节阅读器、剧本=场景/人物排版、图片集=画廊);
  - 未认领/未知 `kind` → **schema 驱动的通用渲染器**(对象=分区,数组=列表/表格,image 字段=缩略图)。
- **编辑:** 复用给 Agent 输出做的 **schema 编辑器**(schema 驱动的表单)编辑 `schema` 与 `data`。
- **手动新建入口(CL9):** 页面上「新建内容对象」→ 选/建 schema → 填 data,用于在 Agent 真实化前
  验证「内容库 → `content_input` → 工作流消费」整条链。
- **扩展性(toC 的底气):** 出一种新内容类型 = 定一份 schema 就能存、能通用展示、能被工作流消费;
  写专属渲染器只是锦上添花,不是正确性前提。

---

## 6. 端到端走查(小说)

1. 内容库「新建」→ `kind:"novel"`,schema = 上述小说结构,`data` 填入《赤壁夜火》三章。
2. 工作流里放一个 `content_input`,绑定该对象,`selectorPath:"chapters"`,`iterate:true`
   → 节点 `outputSchema` 快照为章节 schema `{title,summary,prose}`。
3. 下游 Agent「写作」的用户提示词注入 `{{input.title}}`、`{{input.summary}}`(提示可点选,因 schema 已知)。
4. 运行工作流,`itemIndex=0` → 消费第 1 章 → 出正文/配音/封面;产物 Asset 回链该对象。
5. 系列生产:`itemIndex` 取 0/1/2 各跑一次 → 三章各一条视频。跨集连续性(若强连续)由 item 内
   `hookIn` 字段承载,节点不越界读别的 run。

---

## 7. 复用与不新增

- **复用**:`SchemaFieldRow` 递归 schema、schema 编辑器、`resolveOutputSchema`/`schemaFromConfig`、
  `extract` 节点、`{{}}` 注入、结构化端口、Asset 表(媒体)。
- **不新增范式**:ContentObject 只是把「run 内已能流动的结构化数据」持久化成可被多个 run 引用的共享源。

---

## 8. 不做 / 以后

- 交叉引用做成真正的关系表(CL7 先内嵌)。
- 策划 Agent 自动产出 ContentObject(CL9 先手动)。
- 专属渲染器的丰富度(先通用兜底,按需加)。
- 「一次运行消费多个 item / 复杂选择器 / 跨对象组合」等高级消费。
- ContentObject 的版本化与市场发布(fork 血缘)。

---

## 9. 落地顺序(供后续 writing-plans 展开,本文不含实现)

1. 数据层:`ContentObject` 模型 + 迁移(重塑 Inspiration);`WorkflowRun.contentObjectId/itemSelector`、`Asset.contentObjectId`。
2. 内容库读/写 API + 手动新建/编辑(schema 编辑器复用)。
3. 内容库页面:列表 + 通用渲染器(专属渲染器随后)。
4. `content_input` 节点:绑定对象 + selectorPath + iterate + schema 快照;运行时读取。
5. 运行入口:选 ContentObject/item 绑定到 run;系列生产按 index 批量。
6. 各环节门禁(typecheck/test/lint/build)+ 迁移随 schema 变更补齐。
