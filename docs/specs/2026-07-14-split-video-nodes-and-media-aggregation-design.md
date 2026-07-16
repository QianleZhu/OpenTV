# 拆分生视频节点 + 媒体聚合节点

日期：2026-07-14
状态：已批准，待实现

## 背景与动机

当前 `generate_video` 单个节点靠 `model` 下拉在两种语义完全不同的能力间切换：

- **首尾帧图生视频**（`seedance-i2v`）：`image_urls` 按位置=帧（1 张=首帧，2 张=首帧+尾帧）
- **参考图生视频**（`seedance-ref`）：`image_urls` 是参考图（指导主体/风格，0–9 张）

一个节点承载两套语义导致：端口混乱（`image`/`image2` + 条件出现的 `video`/`audio`）、模型下拉混着两类模型、参考图无法自然地传多张。拆成两个专职节点后各自管理模型、端口清晰；并为「参考图允许多张」引入可复用的媒体聚合能力。

## 目标

1. 删除 `generate_video`，拆成两个节点：**首尾帧图片生视频**、**参考图生视频**。
2. 给端口类型系统引入媒体**数组类型**（`image[]`/`audio[]`/`video[]`）。
3. 新增三个**聚合节点**（图片/音频/视频）：各最多 5 个标量输入 → 1 个数组输出。
4. 模型下拉按子类型过滤，实现「各节点各自管理模型」。

## 非目标（YAGNI）

- 不做标量→数组的自动包装（`image → image[]` 保持不通，必须过聚合节点）。
- 不引入 `text[]`/`structured[]`。
- 结果面板的数组缩略图网格暂不做（先退化为 JSON 展示，不崩即可）。

## 决策记录

- **数组类型 + 聚合节点**（而非在参考图节点上直接开 image1..image5 编号端口）：可复用、画布上一条数组边更干净、符合 ComfyUI 组合范式。
- **三个聚合都建**（图片/音频/视频）：保持系统对称；即使参考图模型实际可能只用第一段音/视频，网关早已按数组下发，无害。
- **直接移除旧节点**：项目处于开发期，影响可控；更新种子图即可。

## 详细设计

### 1. 端口类型系统（`lib/workflow/node-spec.ts`）

`PORT_TYPES` 增加 `"image[]"`、`"audio[]"`、`"video[]"`。

- `canConnect` 保持严格相等：`image[] → image[]` 通，`image → image[]` 不通。
- 引擎零改动：`executor.ts` 装配输入时直接把上游输出拷到目标端口（`inputs[targetPort] = outputs[source][sourcePort]`），数组值原样流过。
- 产物转存零改动：`execute-node.ts` 的 `MEDIA_PORT_TYPES` 只含标量类型，数组端口自动跳过——数组内每个 URL 在其**上游生成节点**执行时已转存 OSS，是永久地址。

### 2. 画布配色/标签（`components/project/workflow-node.tsx`）

`PORT_COLOR`/`PORT_LABEL` 是 `Record<PortType, string>`，TS 强制补全三个新类型：

- 颜色：沿用对应标量类型的同色系（image[]≈image 橙、audio[]≈audio 绿、video[]≈video 紫）。
- 标签：`图片·组` / `音频·组` / `视频·组`。

### 3. 聚合节点（`lib/workflow/nodes/aggregate.ts`）

一个工厂 `makeAggregateNode(kind)` 产出三个定义，静态类型、逻辑复用：

| 节点 type | label | 输入 | 输出 |
|---|---|---|---|
| `aggregate_image` | 图片聚合 | `image1`…`image5`（image，可空，各最多一条边） | `images`（image[]） |
| `aggregate_audio` | 音频聚合 | `audio1`…`audio5`（audio） | `audios`（audio[]） |
| `aggregate_video` | 视频聚合 | `video1`…`video5`（video） | `videos`（video[]） |

`execute`：按 1→5 顺序收集**已连接**的输入（`context.inputs` 中存在且非空的），跳过空位，输出为数组。无配置字段。category=functional。

### 4. 首尾帧图片生视频（`lib/workflow/nodes/generate-video-frames.ts`）

- type：`generate_video_frames`，label：`首尾帧图片生视频`
- 输入：`prompt`(text)、`duration`(text，可选，覆盖配置时长)、`image`(首帧)、`image2`(尾帧，可选)
- 输出：`video`(video)、`cover`(image，=首帧)
- 配置：`model`(select，仅 i2v 模型，默认 `seedance-i2v`)、`resolution`、`aspectRatio`、`generateAudio`、`duration`、`timeout`
- `execute`：`imageUrls = httpsUrls([image, image2])`；要求 prompt 非空、至少首帧；`model = resolveModelId("video", config.model)`；时长优先级 上游 duration > 配置 > 默认，钳制 4–15s；不传 videoUrls/audioUrls。无 AI 时返回占位。

### 5. 参考图生视频（`lib/workflow/nodes/generate-video-reference.ts`）

- type：`generate_video_reference`，label：`参考图生视频`
- 输入：`prompt`(text)、`duration`(text，可选)、`images`(**image[]**)、`audios`(**audio[]**)、`videos`(**video[]**)
- 输出：`video`(video)、`cover`(image，=第一张参考图，尽力而为)
- 配置：`model`(select，仅 ref 模型，默认 `seedance-ref`)、`resolution`、`aspectRatio`、`generateAudio`、`duration`、`timeout`
- `execute`：从 `images`/`audios`/`videos` 数组各取公网 URL → `imageUrls`/`audioUrls`/`videoUrls`；要求 prompt 非空、至少一张参考图；`model = resolveModelId("video", config.model)`；videoUrls/audioUrls 非空才下发。无 AI 时返回占位。

### 6. 模型注册表（`lib/ai/model-registry.ts`）

- 给两条 video 条目加 `videoKind: "i2v" | "ref"`（`seedance-i2v→i2v`，`seedance-ref→ref`）。
- 新增 `videoModelOptions(kind: "i2v" | "ref")`：只返回该子类的下拉项。
- `resolveModelId("video", …)` 不变（仍按规范 ID 匹配任意 video 条目）。

### 7. 注册与种子图

- `lib/workflow/nodes/registry.ts`：移除 `generateVideoNode`；登记 `generateVideoFramesNode`、`generateVideoReferenceNode`、`aggregateImageNode`、`aggregateAudioNode`、`aggregateVideoNode`。删除 `generate-video.ts`。
- `lib/workflow/default-workflow.ts`：种子图 `generate_video` → `generate_video_frames`（保持最简单的「首帧图→视频」演示；聚合/参考图路径在节点选择器备用）。

### 8. AI 网关 / Evolink

小改动（与本设计同一提交落地）：`createVideoTask` 的 gateway 接口与 Evolink 请求体
增加 `videoUrls[]` / `audioUrls[]` / `generateAudio` 参数（`video_urls`/`audio_urls`/
`generate_audio`），支撑参考图节点的参考视频/背景音乐路径,并把默认模型从
mini 档改为 `seedance-2.0-image-to-video`。引擎与产物转存零改动。

## 测试

- `lib/workflow/nodes/nodes.test.ts`：
  - 聚合节点：按序收集已连接输入、跳过空位、输出数组；空输入的行为。
  - 首尾帧节点：stub 路径；真实路径（imageUrls 由 image/image2 组成，走 i2v 模型）；缺 prompt/首帧报错。
  - 参考图节点：stub 路径；真实路径（imageUrls 由 images 数组组成，videoUrls/audioUrls 下发）；缺参考图报错。
  - 移除旧 `generate_video` 用例。
- 图校验：`image[] → image[]` 通过；`image → image[]` 被拒（类型不匹配）。
- `lib/ai/model-registry.test.ts`：`videoModelOptions("i2v")` 只含 i2v、`("ref")` 只含 ref。

## 验证

lint、typecheck、`npm test`、`npm run build`，并本地冒烟：默认工作流可正常运行到底；节点选择器能看到两个视频节点 + 三个聚合节点；画布上 `image[]` 边只允许连到数组端口。
