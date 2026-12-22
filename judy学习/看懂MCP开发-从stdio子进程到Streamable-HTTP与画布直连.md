# 看懂 MCP 开发：从 stdio 子进程到 Streamable HTTP 与画布直连

> 如果你从来没开发过 MCP Server，很容易把它想象成一个高深的新协议或要单独部署的微服务。
>
> 其实在 OpenTV 里，**本地 `stdio` 版 MCP 就是一个 102 行的 `.mjs` 脚本，远程 Streamable HTTP 版 MCP 就是一个 28 行的 Next.js `POST /api/mcp` 路由**。

这篇文章基于 OpenTV 创意画布的真实代码（`packages/mcp/server.mjs`、`lib/canvas/access-token.ts`、`lib/canvas/mcp-server.ts`、`app/api/mcp/route.ts`），顺着一连串新手最容易困惑的问题，把 MCP 的原理、安全边界、通信过程、两种部署形态和实操踩坑一次讲透。

---

## 一、一句话理解 MCP：给 AI 用的「标准转接头」

OpenTV 原本已经有一套给网页和命令行用的 HTTP API（`/api/v1/projects/[projectId]/canvas`），但外部 AI 客户端（Claude Code、Codex、Cursor 等）并不知道你的接口长什么样。

**MCP Server 就是中间那个「翻译官」（就像 USB-C 转接头）**：
- 一边按统一的 MCP 协议（JSON-RPC）和 AI 客户端说话；
- 一边把 AI 的请求翻译成你项目现有的画布能力（调 HTTP API 或直接调服务端函数）。

---

## 二、先搞懂一个小问题：`.mjs` 是什么文件？

打开 OpenTV 的 `packages/mcp/server.mjs`、`packages/cli/opentv.mjs`，会发现它们后缀都是 `.mjs`。

`.mjs` 就是 **ES Module 规范的 JavaScript 文件**（**M** = **Module**）：

| 后缀 | 模块语法 | 怎么理解 |
| --- | --- | --- |
| `.cjs` | `require(...)` / `module.exports` | 老写法（CommonJS） |
| `.mjs` | `import ...` / `export ...` | 新标准（ES Module），直接支持顶层 `await` |
| `.js` | 看 `package.json` | 有 `"type": "module"` 按 `.mjs` 算，没有按 `.cjs` 算 |

**为什么本项目的 CLI 和 MCP 脚本要用 `.mjs`？**
1. 它们是直接用 `node` 运行的独立脚本，不经过 TypeScript 或 Next.js 编译打包；
2. 明确告诉 Node.js 使用 `import/export`，不受根目录 `package.json` 配置影响；
3. 支持顶层 `await`，最后可以直接写 `await server.connect(...)`，不用再包一层 `async function main()`。

---

## 三、开发本地 `stdio` MCP 的 4 个零件（以 `server.mjs` 为例）

核心文件：[packages/mcp/server.mjs](../packages/mcp/server.mjs)（总共 102 行，几乎没写业务逻辑，全在复用 CLI 客户端 [canvas.mjs](../packages/client/canvas.mjs) 和 [nodes.mjs](../packages/client/nodes.mjs)）。

### 1. 启动时「固化」站点、项目和令牌

```js
const client = {
  baseUrl,
  projectId: values.project || process.env.OPENTV_PROJECT_ID || projectCfg.projectId,
  token: process.env.OPENTV_TOKEN || storedToken,
}
```

### 2. 创建服务实例 + 统一错误包装器

```js
const server = new McpServer({ name: "opentv-canvas", version: "1.0.0" })

function tool(name, description, inputSchema, run) {
  server.registerTool(name, { description, inputSchema }, async args => {
    try {
      const result = await run(args)
      return { content: [{ type: "text", text: JSON.stringify(result) }] }
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: JSON.stringify(error.result ?? { error: error.message }) }] }
    }
  })
}
```

每个工具只需声明 4 件事：**名字、给 AI 看的描述、zod 参数校验、执行函数**。

- **为什么要 `catch` 后返回 `isError: true`？** 如果直接 `throw`，客户端只看到一句笼统报错；把后端返回的 `STALE_CONTENT` 冲突详情和最新版本号原样塞回 `content`，**AI 自己就能读懂，然后自动重读画布、换新 `commandId` 重试**。
- **工具设计技巧**：先给轻量「查摘要 / 分页搜索」工具（`canvas_describe`、`canvas_search`），再给「按需读详情 / 校验 / 批量修改」工具，避免一次把整张大画布塞爆上下文。

### 3. 登记 17 个工具

- 查询类：`canvas_describe`、`canvas_search`、`canvas_get_types`、`canvas_get_nodes`、`canvas_get_edges`、`canvas_validate`、`model_list`
- 节点函数：`node_get_tools`、`node_call`
- 编辑类：`canvas_apply`、`canvas_layout`、`asset_attach`
- 素材与技巧：`asset_list`、`asset_get`、`asset_import`（读取本地磁盘文件上传，**本地版独有**）、`skill_list`、`skill_read`

### 4. 接上 `stdio` 通信管道

```js
await server.connect(new StdioServerTransport())
```

本地版 MCP **不需要开端口监听 HTTP**。AI 客户端把 `node server.mjs` 当子进程拉起，双方直接通过 `stdin`/`stdout` 管道收发消息。

> **新手最容易踩的坑**：`stdio` 模式下绝对不能在 `server.mjs` 里用 `console.log("调试信息")`。因为 `stdout` 正在传 JSON-RPC 协议消息，多打印一行普通文字就会把协议冲乱导致断开连接。调试日志必须用 `console.error()`。

---

## 四、核心追问 1：把 `baseUrl`、`token` 传进子进程，子进程真的改不了吗？

**答案是：子进程当然能访问、也能改！真正被“锁住”的是 AI 模型，不是子进程本身。**

把三层角色分开看就非常清楚：

| 角色 | 能不能看到/改 `baseUrl`、`projectId`、`token` | 原因 |
| --- | --- | --- |
| **MCP 子进程 (`server.mjs`)** | **能** | 它必须读到 Token 才能发 `Authorization: Bearer <token>` 请求；这里的信任假设是 `server.mjs` 是你自己项目里可信的代码（且对象本身未 `Object.freeze`，只是工具代码不去改它） |
| **通过 MCP 协议对话的 AI 模型** | **不能** | 17 个工具的入参里没有这三个字段，返回值里也不会带 `token`；`asset_import(filePath)` 也做了图片/视频/音频后缀白名单，传 `~/.opentv/credentials.json` 会被直接拦下 |
| **OpenTV 后端 API** | **真正的安全边界** | 即使有人直接改了 `server.mjs` 或强行换 URL 里的 `projectId`，后端 `verifyCanvasToken` 每次都会重验 `token.projectId === projectId`、成员资格和 scope，越权直接 `403` |

> **现实前提（别忽略）**：上面「模型看不到 Token」仅限于 **MCP 这条通道本身**。如果宿主机客户端（如 Claude Code / Codex）同时拥有电脑的**读文件 / 跑终端命令**权限，而明文 Token 落在磁盘配置或环境变量里，模型仍可能通过**其他工具**读到它。所以依然要坚持最小权限（scope）和可随时撤销的令牌。

---

## 五、核心追问 2：Agent 和 `server.mjs` 之间怎么传 JSON-RPC？

先纠一个常见直觉：**直接发 JSON-RPC 的不是大模型本身，而是包在大模型外面的客户端软件**（Claude Code、Cursor、Codex 等）。

它们通过操作系统最基础的 **stdin / stdout 管道**（一行一条 JSON 字符串，`\n` 分隔）完成接力：

```text
用户说："看看画布有啥"
   ↓
客户端软件 → 发给大模型："用户说了这话，另外你手头有个工具叫 canvas_describe"
   ↓
大模型返回（工具调用意图）：canvas_describe({})
   ↓
客户端软件把它翻译成 JSON-RPC，写进 server.mjs 子进程的 stdin：
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"canvas_describe","arguments":{}}}
   ↓
server.mjs 从 stdin 读到这行 → 调 OpenTV 后端 HTTP 接口 → 把结果写回 stdout：
{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{...画布节点...}"}]}}
   ↓
客户端软件从 stdout 读到结果 → 再喂回给大模型
   ↓
大模型组织成自然语言回答你："画布上目前有 3 个节点……"
```

---

## 六、核心追问 3：其他人的电脑 / 其他 Agent 怎么获得 `server.mjs`？

| 分发方式 | 别人需要做什么 | 适用场景 |
| --- | --- | --- |
| **1. 发成 npm 包（本地 `stdio`）** | 配置 `command: "npx"`, `args: ["-y", "@opentv/cli", "mcp", ...]`，不用克隆仓库 | 最常用，适合需要读用户本地文件的场景（如 `asset_import`） |
| **2. 做成远程 MCP 服务（Streamable HTTP）** | **连 `server.mjs` 和 Node.js 都不需要**，只填一个 URL + Token 就能连 | 适合云端 Agent、网页 Agent 和不想让用户装环境的 SaaS（但读不到用户本机文件） |
| **3. 克隆仓库 / Docker 镜像 / 插件包** | 拉取代码指定本地路径运行（OpenTV 的 `stdio` 版目前在此阶段） | 内部团队或自部署用户 |

---

## 七、实战：在 OpenTV 开发远程 Streamable HTTP MCP

OpenTV 使用的 `@modelcontextprotocol/sdk`（`1.29.0`）自带了 **`WebStandardStreamableHTTPServerTransport`**，原生对接 Next.js App Router 的 `Request` / `Response`。

### 架构变化（对比 `stdio` 版）

```text
【stdio 版】
外部 Agent ──拉起子进程──→ server.mjs (stdio) ──HTTP+Token──→ /api/v1/projects/[id]/canvas

【Streamable HTTP 版（本项目已落地）】
云端/桌面 Agent ──HTTPS + Bearer Token──→ POST /api/mcp（Next.js 路由）
                                              ↓
                                  verifyCanvasToken() 验令牌
                                              ↓
                         createCanvasMcpServer() 直接调服务端业务函数
                                  （不再绕一次 HTTP 调自己！）
```

### 3 个核心文件

1. **共用令牌鉴权** — [lib/canvas/access-token.ts](../lib/canvas/access-token.ts)
   - 抽出 `verifyCanvasToken(request, expectedProjectId?)`，同时服务 `/api/v1/projects/[projectId]/canvas` 和 `/api/mcp`。
   - 对 `/api/mcp` 来说 URL 里没有 `[projectId]`，项目 ID **完全来自令牌本身**，每次请求都查数据库校验令牌有效性、成员资格、`kind === "canvas"` 和 `read` 权限。

2. **服务端直连 MCP 工厂** — [lib/canvas/mcp-server.ts](../lib/canvas/mcp-server.ts)
   - 暴露 **16 个远端工具**（与 `stdio` 版对齐，**去掉了只能读本机磁盘的 `asset_import`**；远端要加素材，由用户先在网页上传拿 `assetId` 再调 `asset_attach`）。
   - 读工具直接查 `prisma.canvas`、`validateCanvasGraph()`、`listCanvasModels()`、`getStoryboard()`；
   - 写工具直接走 `compileCommands()` + `submitBatch()`（共用同项目短写队列、回执防重、乐观锁和错误格式）。
   - **实测踩坑修复**：`@modelcontextprotocol/sdk` v1.29.0 中，如果给无参数工具显式传空 `inputSchema: {}`，部分客户端调用 `{ name: "canvas_describe" }`（省略 `arguments: {}`）会触发 `-32602` 参数校验错误。解决办法是无参数时不传 `inputSchema`：
     ```ts
     server.registerTool(
       name,
       Object.keys(inputSchema).length > 0 ? { description, inputSchema } : { description },
       cb as ToolCallback<T>,
     )
     ```

3. **无状态 HTTP 路由** — [app/api/mcp/route.ts](../app/api/mcp/route.ts)
   ```ts
   export async function POST(request: Request) {
     const auth = await verifyCanvasToken(request)
     if (!auth.ok) return auth.response

     const server = createCanvasMcpServer(auth.ctx)
     const transport = new WebStandardStreamableHTTPServerTransport({
       sessionIdGenerator: undefined, // 无状态：不依赖内存会话
       enableJsonResponse: true,      // 直接返回 JSON，不挂 SSE 流
     })
     await server.connect(transport)
     try {
       return await transport.handleRequest(request)
     } finally {
       await server.close()
     }
   }
   ```
   - **为什么要开 `enableJsonResponse: true`？** 如果走默认 SSE 流式返回，`handleRequest` 返回时流可能还没 flush 完，`finally` 里调 `server.close()` 有提前切断流的风险；开启纯 JSON 响应后，`handleRequest` 会等所有工具执行完毕再 resolve，此时 `finally` 关闭实例 100% 安全，也不用担心反向代理缓冲问题。
   - `GET` / `DELETE` 统一返回 `405 Method Not Allowed`。

---

## 八、它怎么调用画布？网页怎么实时看到变化？

虽然不经过浏览器，但远端 MCP 的写入和网页按钮、CLI、内置 Pi Agent **完全汇聚在同一条管道上**：

```text
POST /api/mcp（tools/call: canvas_apply）
  ▼
compileCommands()      校验端口、模型参数、把 $ref 转成真实 ID
  ▼
submitBatch()          短写队列 + 查回执表 + 乐观锁事务写 Canvas & CanvasCommandReceipt
  ├── 返回 Agent：新 version / 真实节点 ID / 画布链接（或 isError: true + STALE_CONTENT）
  └── publishCanvas() → Redis Pub/Sub → /api/projects/[id]/canvas/events (SSE)
                                            ▼
                                浏览器 canvas-sync.ts 收到 canvas.changed
                                            ▼
                                空闲时自动刷新画面；拖动/打字期间延后或三方合并
```

- **网页没开着**：照样落库 PostgreSQL，下次打开 `/canvas/[projectId]` 即可看到。
- **网页开着**：落库后立刻通过 Redis → SSE 通知浏览器，节点当场出现在画布上。

---

## 九、外部 Agent 怎么接入这两种 MCP？

先在 OpenTV 画布里签发一个**项目访问令牌**（按需勾选 `read` / `edit` / `delete` / `assets:read` / `assets:upload` / `skills:read`）。

### 方式 A：接入本地 `stdio` 版

Claude Code 一行命令：
```bash
claude mcp add opentv-canvas \
  -e OPENTV_BASE_URL=http://localhost:3000 \
  -e OPENTV_PROJECT_ID=你的项目ID \
  -e OPENTV_TOKEN=你的项目令牌 \
  -- node D:/OpenTV/packages/mcp/server.mjs
```

Cursor / Codex / Claude Desktop JSON 配置：
```json
{
  "mcpServers": {
    "opentv-canvas": {
      "command": "node",
      "args": ["D:/OpenTV/packages/mcp/server.mjs", "--project", "你的项目ID"],
      "env": {
        "OPENTV_BASE_URL": "http://localhost:3000",
        "OPENTV_TOKEN": "你的项目令牌"
      }
    }
  }
}
```
*(也可以把脚本换成 `packages/cli/opentv.mjs` + `"mcp"` 子命令，底层会自动拉起 `server.mjs`。)*

### 方式 B：接入远程 Streamable HTTP 版（无需 Node.js 和仓库代码）

```json
{
  "mcpServers": {
    "opentv-canvas": {
      "type": "http",
      "url": "https://opentv.fans/api/mcp",
      "headers": {
        "Authorization": "Bearer 你的项目令牌"
      }
    }
  }
}
```
*(本地调试时把 `url` 换成 `http://localhost:3000/api/mcp`。别把包含真实令牌的配置文件提交进 Git。)*

---

## 十、每次调用 `/api/mcp` 严格会发生什么？到底有没有「握手」？

### 每次 `POST /api/mcp` 的 6 步生命周期

1. **检查方法**：不是 `POST`（如 `GET` / `DELETE`）→ 直接返回 **`405`**。
2. **重验令牌（2 次主键查询）**：解密 Bearer Token → 查 `canvasAccessToken` 表 → 查 `findAccessibleProject` 核对成员资格和 `canvas` 类型 → 不通过直接 **`401` / `403`**（撤销立即生效，零缓存滞后）。
3. **现场建临时服务**：`new McpServer` 注册 16 个闭包绑定当前项目的工具 + `new WebStandardStreamableHTTPServerTransport` 无状态传输层，然后 `server.connect(transport)`。
4. **SDK 校验头 & 分发 `method`**：
   - `Accept` 必须同时包含 `application/json` 和 `text/event-stream`（否则 `406`），`Content-Type` 必须是 `application/json`（否则 `415`）。
   - `initialize` → 返回服务名与能力（**不碰画布表**）。
   - `notifications/initialized` → 返回 **`202`** 空响应。
   - `tools/list` → 返回 16 个工具说明与 JSON Schema（**不碰画布表**）。
   - `tools/call` → 执行工具函数。
5. **执行画布逻辑**：读库或走 `compileCommands` + `submitBatch`（并触发 Redis SSE），业务/权限/冲突错误一律 `catch` 转成 **`isError: true`** 的 JSON 文本返回。
6. **用完即毁**：`finally` 里执行 `await server.close()`，内存里不留任何会话状态。

### 关键顿悟：无状态 HTTP MCP 其实没有真正的「握手」

虽然官方 SDK 客户端启动时仍会礼貌性地发 `initialize` → `notifications/initialized` → `tools/list`（为了兼容有状态的服务端），但对咱们无状态的 `/api/mcp` 来说：

- **服务端根本不记会话、不发 `Mcp-Session-Id`**；
- `initialize` 只是问一句*“你是谁、用什么协议版本、支持 tools 吗？”*，答完就忘；
- 就算客户端跳过 `initialize` 直接 `POST` 一条 `tools/list` 或 `tools/call`，只要头和令牌合法，服务端同样照常处理。

**一句话总结对比**：
- **有状态 MCP**（`stdio` 或开启了 `sessionIdGenerator` 的 HTTP）：真是「建立连接/会话 → 干活 → 断开」。
- **无状态 Streamable HTTP MCP**（OpenTV 的 `/api/mcp`）：本质就是**套了 MCP JSON-RPC 外壳的普通无状态 REST 接口**——重启不掉线、多实例部署无需粘性会话、不同项目令牌绝不串台。

---

## 十一、怎么测试 MCP Server？

不需要真的接大模型花钱，直接用官方 SDK 自带的 Client 写集成测试就行：

- **测 `stdio` 版**：见 [lib/canvas/cli.integration.test.ts](../lib/canvas/cli.integration.test.ts)（用 `StdioClientTransport` 启动 `packages/mcp/server.mjs`）。
- **测 Streamable HTTP 版**：见 [lib/canvas/mcp-http.integration.test.ts](../lib/canvas/mcp-http.integration.test.ts)（用 `StreamableHTTPClientTransport` 请求本地 HTTP 包装的 `/api/mcp`）。
- **单元测试**：见 [lib/canvas/mcp.test.ts](../lib/canvas/mcp.test.ts)（确认导出 16 个工具且排除 `asset_import`）。

在隔离 PostgreSQL + Redis 上，集成测试已完整验证：未授权 `401`、`GET` 返回 `405`、工具发现对齐、`canvas_describe`、`canvas_apply` 批量建节点连线、`commandId` 幂等重放、过期版本 `STALE_CONTENT` 冲突、`node_call` 读取、`canvas_validate`、`model_list`、`assets:read` 权限拦截以及撤销令牌后立刻 `403`。

---

## 十二、除了 MCP，还有 CLI（`opentv.mjs`）：外部 Agent 怎么接入和调用？

除了 `stdio` MCP 和远程 HTTP MCP，OpenTV 还提供了一个独立的命令行工具：[packages/cli/opentv.mjs](../packages/cli/opentv.mjs)（底层请求复用 [packages/client/canvas.mjs](../packages/client/canvas.mjs)）。

### 1. 它也是启动一个进程吗？

**是的，但生命周期和 `stdio` MCP 完全不同**：

- **`stdio` MCP（`server.mjs`）**：**常驻子进程**。客户端拉起一次后，只要对话没结束它就一直活着，等 `stdin` 来消息。
- **CLI（`opentv.mjs`）**：**用完即退的短进程**。外部 Agent 每执行一条命令，就启动一次 `node opentv.mjs ...`，它发完 HTTP 请求、往 `stdout` 打一行 JSON、设置退出码，然后立刻退出。

### 2. 外部 Agent 怎么接入和调用它？

只要 Agent 有**执行 Shell 命令**的能力（如 Claude Code、Codex），就能直接调，不需要配置 `mcpServers`：

```bash
# 设置站点和令牌（或先运行 login 存到 ~/.opentv/credentials.json）
export OPENTV_BASE_URL=https://opentv.fans
export OPENTV_TOKEN=你的访问令牌

# 用户级命令（无需先绑定项目）
node packages/cli/opentv.mjs projects list
node packages/cli/opentv.mjs models list

# 画布级命令（通过 --project、OPENTV_PROJECT_ID 或 opentv use <id> 指定）
node packages/cli/opentv.mjs canvas describe --project <项目ID>
node packages/cli/opentv.mjs canvas apply --project <项目ID> --file batch.json --dry-run
```

*(另外 `node packages/cli/opentv.mjs mcp` 还能直接当启动器，内部用 `spawn` 拉起 `packages/mcp/server.mjs` 并透传环境变量和 stdio。)*

为了方便 Agent 做自动化判断，CLI 给 HTTP 状态码映射了固定退出码（见 [packages/client/canvas.mjs](../packages/client/canvas.mjs) 和 [packages/cli/opentv.mjs](../packages/cli/opentv.mjs)）：

| 退出码 | 含义 | Agent 该怎么处理 |
| --- | --- | --- |
| `0` | 成功 | 读取 `stdout` 里的 JSON 继续 |
| `2` | 参数/格式错误（含 `400`） | 修正命令或 JSON 入参 |
| `3` | 缺少/失效令牌或权限不足（`401` / `403`） | 提醒用户重新配置令牌或补 scope |
| `4` | 资源不存在（`404`） | 检查 ID 是否拼错 |
| `5` | 并发冲突（`409`） | 重读画布最新 `version`，换新 `commandId` 重试 |
| `6` | 服务端异常（`5xx`）或网络/未知错误 | 稍后重试或上报错误 |
| `1` | 其他错误 | 按 `stderr` 返回的 JSON 排查 |

---

## 十三、三种外部接入方式对比：CLI vs `stdio` MCP vs 远程 HTTP MCP

把链路放到一起看，就再也不会混了：

```text
1. CLI（短进程）
   外部 Agent ──拉起子进程──→ opentv.mjs ──发 HTTP + Bearer Token──→ /api/v1/projects/[id]/canvas（或 /api/v1/projects）
   （每次命令启动→发请求→打印 JSON→退出）

2. stdio MCP（常驻子进程）
   外部 Agent ──stdin/stdout JSON-RPC──→ server.mjs ──发 HTTP + Bearer Token──→ /api/v1/projects/[id]/canvas
   （一次拉起、常驻通信）

3. 远程 Streamable HTTP MCP（无子进程）
   外部 Agent 客户端 ──直接发 HTTPS POST（JSON-RPC + Bearer Token）──→ /api/mcp ──进程内直调服务端函数
   （不启动任何本地子进程）
```

### 追问 1：它们调用的 HTTP 和浏览器里调用的是同一个接口吗？

**入口接口不是同一个，但最底层的写库管道是同一个：**

| 调用方 | 入口 | 鉴权方式 | 数据形态 |
| --- | --- | --- | --- |
| **网页浏览器** | `PATCH /api/projects/[id]/canvas` | Cookie 登录态 | 增量 patch（delta） |
| **CLI / `stdio` MCP** | `/api/v1/projects/[id]/canvas` | `Authorization: Bearer <token>` | 批量命令（带 `$ref`、`commandId`、`baseVersion`） |
| **远程 HTTP MCP** | `POST /api/mcp` | `Authorization: Bearer <token>` | MCP JSON-RPC |
| **内置 Pi Agent** | 无 HTTP（进程内调用） | 服务端上下文 | 批量命令 |

虽然门牌号不同，但所有画布写入最终**全部汇聚到同一个核心函数 `submitBatch()`**（`lib/canvas/submit.ts`），共用同一套短写队列、回执防重、乐观锁、冲突检测和 Redis → SSE 实时广播。

### 追问 2：远程 HTTP 发请求到 `/api/mcp` 后，是谁发出请求的？

**是外部 Agent 所在的客户端软件**（Cursor、Claude Desktop、Claude Code 或你自己写的 Agent 服务）拿着你配置的 URL 和 `Authorization: Bearer <token>` 直接往 `https://.../api/mcp` 发 HTTP POST，**大模型本身并不直接发网络请求**。

---

## 十四、举个例子：一条 JSON-RPC 进来后，MCP SDK 到底干了什么？

假设外部 Agent 想在画布上新建一个图片节点，客户端往 `POST /api/mcp` 发了下面这条 JSON-RPC 请求：

```json
{
  "jsonrpc": "2.0",
  "id": 42,
  "method": "tools/call",
  "params": {
    "name": "canvas_apply",
    "arguments": {
      "projectId": "proj_123",
      "commandId": "cmd-001",
      "baseVersion": null,
      "operations": [
        { "op": "create_node", "ref": "img", "type": "image", "fields": { "title": "咖啡馆", "prompt": "晨光照在木桌上" } }
      ]
    }
  }
}
```

整条链路里，代码和 SDK 的分工非常清楚：

1. **我们自己的门禁**（[app/api/mcp/route.ts](../app/api/mcp/route.ts)）：先调 `verifyAccessToken(request)` 验 Bearer Token；没通过直接 `401` / `403`，**请求连 SDK 都进不去**。
2. **我们建临时服务**（[lib/canvas/mcp-server.ts](../lib/canvas/mcp-server.ts)）：`createCanvasMcpServer(auth.ctx)` 把工具、资源、提示词模板全部注册进 `McpServer`。
3. **SDK 接手（`transport.handleRequest(request)`）**：
   - 校验 `Accept` / `Content-Type` 等 HTTP 头，解析 JSON-RPC；
   - 看到 `method === "tools/call"`，去内部工具表查 `params.name === "canvas_apply"`；
   - 用注册时的 Zod schema 校验 `params.arguments`，**参数错了直接拦截并返回 `-32602`**，不进业务代码；
   - 校验通过后，调用我们注册的回调函数。
4. **我们自己的后厨（回调函数）**：实时校验目标项目权限 → `compileCommands()` → `submitBatch()` 落库 + 触发 Redis SSE 通知网页 → 返回结果对象。
5. **SDK 打包响应**：把回调返回值包成标准 JSON-RPC 响应（匹配原请求的 `"id": 42`）：
   ```json
   {
     "jsonrpc": "2.0",
     "id": 42,
     "result": {
       "content": [
         { "type": "text", "text": "{\"commandId\":\"cmd-001\",\"version\":\"...\",\"result\":{\"refs\":{\"img\":\"node_abc\"},...}}" }
       ]
     }
   }
   ```
6. **我们收尾**：`finally` 里执行 `await server.close()`。

### 一句话总结 `@modelcontextprotocol/sdk` 的全部职责

除了「解析 JSON-RPC、按 `params.name` 找工具并调用」，它一共替你做了 4 件事：

1. **传输层杂活**：校验 HTTP 头、区分请求与通知（通知回 `202`）、匹配 `id`、同一套 `McpServer` 可无缝切换 `stdio` 和 HTTP。
2. **协议元信息自动应答**：响应 `initialize`、`tools/list` 等，自动把 Zod schema 转成 JSON Schema 给模型看。
3. **参数安检（`-32602`）**：少传字段、类型不符直接在进业务前拦下。
4. **返回值与错误格式打包**：把结果和异常统一封装成 MCP 规范的 `result.content` / `isError`。

而 **鉴权（Bearer Token）、权限校验（`scope`）、业务并发控制和数据库操作**，SDK 一概不管，全部由我们自己实现。

---

## 十五、继续演进：加上只读资源（Resources）与提示词模板（Prompts）

> **代码演进说明**：在初版博客完成后，远端 MCP 又完成了一次升级：
> 1. 鉴权从单项目令牌升级为**用户级令牌**（`verifyAccessToken` + 按需 `resolveCanvasProject`），工具从 16 个扩到 **20 个**（新增 `project_list`、`project_get`、`project_create`、`project_delete`），可跨项目操作任意所属画布。
> 2. 在无状态 `POST /api/mcp` 上直接新增了 **3 个只读资源** 和 **2 个提示词模板**（`app/api/mcp/route.ts` 一行未改）。

### SDK 支持、之前没开的 4 项能力：要不要全加？

| 能力 | 作用 | 难度 | OpenTV 现状与取舍 |
| --- | --- | --- | --- |
| **Resources（只读资源）** | 按 URI 挂载**无副作用上下文**（规则、目录、画布快照），让客户端像读文件一样引用 | **简单**（纯无状态） | ✅ **已加 3 个**（仅读取，不含订阅） |
| **Prompts（提示词模板）** | 把高频工作流规范固化成**一键模板**，客户端可直接选模板填参数 | **简单**（纯无状态） | ✅ **已加 2 个** |
| **SSE 流式推送** | 服务端主动推进度/变更通知（如视频生成进度、`resources/updated`） | **偏重** | ⏸ **暂不加**：需开放 `GET /api/mcp` 长连接 + Redis Pub/Sub |
| **有状态会话（`Mcp-Session-Id`）** | 跨请求记住会话上下文、支撑订阅记录 | **偏重** | ⏸ **暂不加**：需进程外会话存储或粘性路由 + 超时清理，破坏无状态多实例扩缩容 |

当前 OpenTV 的 20 个工具都是毫秒级读写，等以后要把「长耗时异步生成视频/图片进度」推送给外部 Agent 时，再考虑引入 SSE 推送和有状态会话。

### 本次新增的 3 个资源与 2 个模板

定义都在 [lib/canvas/mcp-server.ts](../lib/canvas/mcp-server.ts)：

- **Resources（`REMOTE_MCP_RESOURCES`）**
  - `opentv://schema/canvas-types`：节点类型、端口规则与可编辑字段（静态 JSON）
  - `opentv://catalog/models`：当前可用图片/视频/对话模型及约束（静态 JSON）
  - `opentv://projects/{projectId}/canvas`：动态模板资源——`list` 列出当前用户有权访问的画布项目，`read` 实时走 `resolveCanvasProject` 校验权限后返回版本、节点摘要与连线数
- **Prompts（`REMOTE_MCP_PROMPTS`）**
  - `canvas_review`：参数 `projectId`、可选 `goal` → 引导 Agent 按 `canvas_describe` → `canvas_validate` → 定位具体节点与连线输出审阅清单
  - `canvas_plan_shots`：参数 `projectId`、`topic`、可选 `shotCount` → 把 `canvas_describe` → `model_list` → `canvas_apply`（先 `dryRun: true` 预演、带 `commandId` / `baseVersion` / `$ref`、遇 `STALE_CONTENT` 重读重试）固化成一键指令

*(MCP 规范要求 prompt 参数均为字符串，因此 `argsSchema` 统一使用 `z.string()`。)*

### 外部客户端怎么获取 Resources 和 Prompts？

和调工具完全一样，还是往 `POST /api/mcp` 发带 `Authorization: Bearer <token>` 的 JSON-RPC，只换 `method`：

**1. 列出 / 读取资源**
```json
{ "jsonrpc": "2.0", "id": 1, "method": "resources/list" }
{ "jsonrpc": "2.0", "id": 2, "method": "resources/read", "params": { "uri": "opentv://projects/<项目ID>/canvas" } }
```
*(想单独看动态 URI 模板规则，可调 `resources/templates/list`；内容在 `result.contents[0].text`。)*

**2. 列出 / 渲染提示词模板**
```json
{ "jsonrpc": "2.0", "id": 3, "method": "prompts/list" }
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "prompts/get",
  "params": {
    "name": "canvas_plan_shots",
    "arguments": { "projectId": "<项目ID>", "topic": "雨夜咖啡馆邂逅", "shotCount": "3" }
  }
}
```
*(拼好的提示词在 `result.messages[0].content.text`。)*

**3. 用官方 MCP SDK 客户端调用**
```ts
const { resources } = await mcp.listResources()
const res = await mcp.readResource({ uri: "opentv://schema/canvas-types" })

const { prompts } = await mcp.listPrompts()
const prompt = await mcp.getPrompt({ name: "canvas_review", arguments: { projectId: "<项目ID>", goal: "检查连线" } })
```

**4. 在真实客户端里（Claude Desktop / Cursor 等）三者的触发分工**
- **Tools**：模型自己决定什么时候调；
- **Resources**：通常是用户选（或 `@` 引用）挂载成上下文喂给模型；
- **Prompts**：通常是用户点选模板（类似 `/` 指令）填参后作为一条 user 消息发给模型。
