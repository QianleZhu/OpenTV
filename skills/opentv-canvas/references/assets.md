# 素材导入与引用规则

- 服务端不接受客户端本机路径。先由本地 CLI（`assets import <file>`）或本地 MCP（`asset_import`）上传，拿到项目素材 ID。
- 使用 `create_node` + `assetId`（或 MCP `asset_attach`）将已有素材放入画布展示节点，再用 `connect` 把素材节点连到目标图片/视频节点。
- 提示词中统一使用 `@节点名` 引用素材，**严禁手写 `@image1`、`@图片1`、`<<<image_1>>>`**，这些是由系统在生成前按连线和引用顺序自动编译的产物。
- 每次提到角色或场景都需要带 `@名字`，模型参考图上限请通过 `models list` 查询。
