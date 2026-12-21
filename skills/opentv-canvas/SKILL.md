---
name: opentv-canvas
description: 通过 OpenTV CLI 在已有创意画布项目中读取节点、规划分镜、批量编辑独立节点和连线。适合把剧本搭成可供创作者检查的画布，不用于启动生成或运行生产工作流。
---

# OpenTV 创意画布

在仓库根目录使用 Node.js 运行 `node packages/cli/opentv.mjs`。通过环境变量 OPENTV_BASE_URL、OPENTV_PROJECT_ID、OPENTV_TOKEN 选择站点、项目和网页钥匙按钮签发的令牌。不要把令牌写进命令、项目文件或输出。

先用 `whoami` 核对项目与权限，用 `canvas describe --json` 读取当前版本和真实连线。通过 `nodes get ID` 读取目标全文。保留用户已有的引用顺序和资产名称。只编辑独立的 text、image、video 节点。文本 content 传纯文本，图片和视频使用 prompt。

将用户指定的本地剧本拆成镜头，每镜保留景别、动作与时长。参考 [五镜头示例](five-shots.json) 的临时引用和连线。使用当前 version 作为 baseVersion，每次新操作生成独立 commandId。已有节点使用真实 ID，更新使用 update_node 并携带 id、fields 和 expected 原值。布局只包含指定节点。

```bash
node packages/cli/opentv.mjs canvas apply --file operations.json --dry-run --json
node packages/cli/opentv.mjs canvas apply --file operations.json --json
node packages/cli/opentv.mjs edges list --json
```

核对回执 result.refs、画布链接和每个镜头的参考线。网络响应丢失时复用原文件。退出码 5 表示版本冲突，重新读取并判断哪些修改仍然成立，避免覆盖用户新输入。媒体生成由创作者在网页发起。
