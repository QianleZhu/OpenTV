# 引用素材库的三个节点 + 打通真实素材选择

日期：2026-07-15
状态：已批准，待实现

## 背景与动机

工作流需要引用素材库里的角色图、角色音、参考视频等（连续剧生产的「身份资产」锚点）。
现状缺口：`asset_input` 节点返回占位图，配置里的素材选择器「待接入」，`execute` 从不查真实素材。
这是「连续剧」大愿景的 B3 地基——它一通，角色图/角色音才能进工作流，喂给刚建好的
参考图生视频（人物一致）与配音（声音一致）节点。

沿用 `content_input` 的成熟范式：**运行触发时**在服务端（有 DB）解析绑定的素材成 URL，
按 nodeId 塞进 `inputParams`；节点 `execute` 只从 `inputParams` 读切片（引擎/节点永不碰 DB）。

## 目标

1. 三个显式节点替换配置驱动的 `asset_input`：素材图片 / 素材视频 / 素材音频。
2. 打通真实素材选择：list API + 选择器控件（图片带缩略图）+ 运行触发解析。
3. 删除旧 `asset_input`，迁移已存图。

## 非目标（YAGNI）

- 上传素材通路（目前只能靠工作流产物 promote 入库）。
- 素材命名/元数据完善（promote 来的素材无 name 字段）。

## 决策记录

- 三个显式节点（而非配置驱动 kind），与「拆生视频」一致的显式化偏好。
- 选择器：图片缩略图 + 音视频文字项（选角色图是主场景）。
- 删除 `asset_input` + 迁移 DB（与删 `generate_video` 一致）。

## 详细设计

### 1. 三个节点（工厂 `lib/workflow/nodes/asset-ref.ts`）

`makeAssetNode(kind)` 产出三个定义 + 导出 `ASSET_SLICE_KEY`：

| type | label | 输出端口 | 配置 |
|---|---|---|---|
| `asset_image` | 素材图片 | `image`(image) | `assetId`(assetRef, assetKind=image) + `label`(提示词名称) |
| `asset_video` | 素材视频 | `video`(video) | `assetId`(assetRef, assetKind=video) + `label`(提示词名称) |
| `asset_audio` | 素材音频 | `audio`(audio) | `assetId`(assetRef, assetKind=audio) + `label`(提示词名称) |

- category=structural，`inputs: []`。
- `execute`：从 `inputParams[ASSET_SLICE_KEY][nodeId]` 读 `{url, assetId, kind}` → 输出对应端口。
  未绑定（无 assetId）或已解析为 null（素材被删）则报错，不编造占位（与 content_input 一致）。
- `label`(提示词名称，后补)：随输出对象透传，下游参考图生视频据此机械生成
  「名字=@图片N」映射行；语义只在绑定点写一次。

### 2. 选择器控件

- `lib/workflow/node-spec.ts`：`ConfigField` 加可选 `assetKind?: "image" | "audio" | "video"`。
- `components/project/node-config-dialog.tsx`：新增 `AssetRefControl`（照 `ContentRefControl`）：
  fetch 素材列表 → 按 `assetKind` 客户端过滤 → 选中写 `config.assetId` + `config.assetUrl`
  （url 快照供画布预览）。图片项缩略图网格；音/视频项自带试听/预览播放器；
  顶部「已选素材」预览区。画布节点内直接渲染绑定素材（`AssetNodePreview`，ComfyUI 式）。
- 新增 list API `GET /api/projects/[projectId]/assets` → `{ items: AssetItem[] }`（复用 `listProjectAssets`）。

### 3. 运行触发解析（`app/api/projects/[projectId]/workflow/run/route.ts`）

仿现有 content 解析块，加一段 asset 解析：
- 遍历图节点，`asset_image/asset_video/asset_audio` 取 `config.assetId`；
- 用 `getProjectAsset(projectId, assetId, prisma)` 查 `{id, kind, url}`；缺失（被删）→ 422 拒绝运行；
- `assetSlices[node.id] = { url, kind, assetId }`；非空则 `inputParams[ASSET_SLICE_KEY] = assetSlices`。
- `lib/assets/store.ts` 加 `getProjectAsset(projectId, id, db)`（findFirst by id+projectId+deletedAt=null，选 id/kind/url）。

### 4. 移除 `asset_input` + 迁移

- 删 `lib/workflow/nodes/asset-input.ts`；注册表换成 3 个新节点。
- 实现时查真实 DB：有工作流图引用 `asset_input` 则原地迁移——按其 `config.kind`
  映射到 `asset_image/video/audio`，`assetId` 保留，输出端口名从 `asset` 改为对应端口
  （需同步改与该输出相连的边的 `sourcePort`）。若边指向不存在端口则报告、跳过人工处理。
- **执行记录（2026-07-15）**：实现当日已对真实 DB 做一次性核查，全库 0 个工作流引用
  `asset_input`（该节点此前只返回占位素材，从未被真实绑定），故无迁移脚本入库。

### 5. 产物转存

无改动：`persist-artifacts` 的 `isRemoteTemporaryUrl` 已跳过自家 OSS 的 URL，
素材节点输出的是素材库永久地址，不会被重复转存。

## 测试（TDD）

- 三个节点：从 `inputParams[ASSET_SLICE_KEY][nodeId]` 解析出 url；未绑定报错；端口类型正确。
- `getProjectAsset`：命中；跨项目不串（别的项目的 id 查不到）。
- 运行路由（若有对应测试基座）：asset 节点被解析进 `inputParams`。
- 目录/校验：3 个新节点出现、输出类型正确；`asset_input` 已不在注册表。

## 验证

lint / typecheck / `npm test` / `npm run build`；查真实 DB 无 `asset_input` 残留；
本地冒烟：节点选择器出现三个素材节点，图片选择器带缩略图。
