---
name: opentv-canvas
description: 通过 OpenTV CLI 或 MCP 在已有创意画布项目中读取节点、规划分镜、导入本地素材、批量编辑独立节点与连线并校验画布结构。适合把剧本和参考图搭成可供创作者检查的画布，不用于自动启动计费媒体生成或运行生产工作流。
---

# OpenTV 创意画布

在仓库根目录通过 `npm run opentv -- ...` 或 `node packages/cli/opentv.mjs ...` 调用 CLI；也可通过 `node packages/cli/opentv.mjs mcp` 启动 stdio MCP 服务（无需预先绑定 `projectId`）。

## 认证与项目定位
- 推荐在网页「设置 → CLI / MCP 访问令牌」签发**用户级令牌**（匹配账户本人，无需预先绑定单个项目），可通过 `opentv login` 保存或用 `OPENTV_TOKEN` 注入。
- 无需项目 ID 即可执行 `projects list`、`projects get <id>`、`projects create`、`projects delete <id>` 与 `models list`。
- 画布级命令的项目优先级：显式 `--project` > 环境变量 `OPENTV_PROJECT_ID` > 当前目录 `.opentv/project.json`（可用 `opentv use <projectId>` 写入）。
- MCP 工具同样支持在每次调用时传入 `projectId` 参数（不传则使用可选的默认项目）。

## 标准工作流
1. `whoami` 核对项目与授权范围（`read` / `edit` / `delete` / `assets:read` / `assets:upload` / `skills:read`）。
2. `canvas describe --json` 或 `canvas search --json` 读取当前 `version` 和节点摘要。
3. 需要改写节点前，先用 `nodes get <id>` 或 `nodes call <id> getContent` / `getPrompt` 读取全文，保留用户已有的 `@资产名` 引用和顺序。
4. 本地参考图用 `assets import <file>` 上传到项目素材库，获得 `assetId` 后通过 `create_node`（带 `assetId`）放入画布。
5. 构造批量操作文件（参考 `examples/five-shots.json` 或 `examples/ad-three-shots.json`），批次内用 `$ref` 引用新建节点，始终先 `--dry-run` 预览，再正式 `canvas apply --file operations.json --json`。
6. 提交后运行 `canvas validate --json` 与 `edges list --json` 回读节点 ID、参考连线和引用，把画布链接与清单返回给创作者。**不要自动发起计费生成。**

## 按需阅读的规则
- 节点类型、端口与节点函数：[references/nodes.md](references/nodes.md)
- 自动排版与跳过人工节点：[references/layout.md](references/layout.md)
- 素材上传与引用规则：[references/assets.md](references/assets.md)
- 并发冲突、退出码与重试恢复：[references/conflicts.md](references/conflicts.md)
