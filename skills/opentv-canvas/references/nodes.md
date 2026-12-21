# 节点类型、端口与函数约定

## 可创建的独立节点
- `text`：剧本、文案、分镜说明。可写字段：`title`、`content`（传入纯文本，服务端转 HTML）。
- `image`：参考图或生图节点。可写字段：`title`、`prompt`、`model`、`aspectRatio`、`resolution`。
- `video`：视频分镜节点。可写字段：`title`、`prompt`、`model`、`aspectRatio`、`duration`、`audio`。

## 只读节点（外部命令不直接改写）
- `script`：支持 `getStory`、`listShots`、`getShot`、`listAssets` 只读查询。
- 绑定了 `scriptNodeId` 或位于 `parentId` 组内的媒体节点、以及 `groupShell` 组壳：外部仅只读。

## 节点函数发现与调用
- 先调 `nodes tools <id>`（或 MCP `node_get_tools`）查询当前实例与权限开放的函数。
- 文本节点支持 `getContent` / `setContent` / `appendContent` / `replaceText`；图片/视频节点支持 `getPrompt` / `setPrompt` / `getConfig` / `setConfig` / `getReferences` / `getOutput`。
- 写入函数必须提供 `commandId`、`baseVersion` 和 `expected` 原值。
