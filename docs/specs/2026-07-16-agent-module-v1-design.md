# Agent 模块 v1:会说话会干活的规划层

日期：2026-07-16
状态：已批准，实现中

## 背景与动机

规划层聊天 Agent 是平台最后一块假的核心（现为 CHAT_HISTORY + setTimeout 演示）。
本切片把它真实化：能对话、能把剧本写进内容库、能实例化/搭建工作流、能受控触发运行。
v2+ 再做：多 Skill 意图路由 UI、双栏实时画布、MCP 挂载、知识库 RAG、用户自定义 Skill。

## 决策记录

- **框架 = Vercel AI SDK（已在栈内，ai@7）**，不引入 LangChain/LangGraph：
  编排层已有自研工作流引擎，聊天 Agent 只需要「会用工具的对话循环」；
  v0.app 本身就是 Vercel 用 AI SDK 搭的，同形态同底座。
- **v0.app 的四课**（用户点名的对标）：
  1) 约束输出空间——Agent 只产两种受校验产物：内容对象（`contentCreateBody`）、
     工作流图（`validateGraph`），不合法即打回重试；
  2) 品味编码成 Skill——漫剧 Skill = 本项目已验证的剧本（分镜组、Seedance 语法、
     一致性锚、导演提示词写法）；
  3) blocks 优先——**预设优先、自由搭图兜底**（用户拍板）：Skill 附带调通的工作流
     预设（前置素材/整集生产），Agent 首选实例化预设；
  4) 计划先行——plan_todos 工具，先列清单再执行，流式可见。
- **人工闸保留**：Skill 规定触发运行前必须向用户确认（真金白银）。
- **会话模型从简**：v1 每项目一个自动创建的默认会话；多会话管理后续。
- **意图识别从简**：分类函数就位（多 Skill 时用便宜模型枚举分类），v1 单 Skill 直通。

## 架构

```
聊天页(useChat 流式) ← SSE ← POST /api/projects/[id]/chat
                                └─ streamText 多步工具循环(getAgentModel)
                                     system = 基础人格 + Skill 片段 + 项目状态摘要
                                     tools  = plan_todos / create_content / update_content
                                              / instantiate_workflow_preset / build_workflow
                                              / run_workflow / read_run_results
lib/agent/
  system-prompt.ts   装配三段式 system
  project-summary.ts 项目状态摘要(内容/工作流/素材清单,一次查询)
  intent.ts          Skill 选择(单 Skill 直通;多 Skill 走便宜分类)
  tools.ts           buildAgentTools({projectId,userId,db}) → AI SDK ToolSet
  skills/
    index.ts         Skill 注册表 {id,name,system,presets}
    comic-drama.ts   漫剧 Skill:system 片段 + 两张预设图(contentId 占位)
lib/chat/store.ts    ChatSession/ChatMessage CRUD(可注入 db,测试用假库)
lib/workflow/trigger-run.ts  从 run 路由抽出的触发逻辑(内容/素材解析+建 run+执行),
                             路由与 run_workflow 工具共用,行为不变
```

## 数据模型（Prisma 迁移）

- `ChatSession`: id/projectId/title/createdById/createdAt/updatedAt（项目级联删除）
- `ChatMessage`: id/sessionId/role("user"|"assistant")/content(text)/parts(Json?,
  存 AI SDK UIMessage parts 含工具轨迹)/createdAt（会话级联删除）

## 工具规格（全部 zod 入参校验，打到已有真实模块）

| 工具 | 入参 | 行为 |
|---|---|---|
| plan_todos | todos[{content,status}] | 回显任务清单（UI 渲染成清单卡） |
| create_content | templateId,name,description?,data | 模板 schema+data 过 contentCreateBody → createContentObject；返回 id |
| update_content | contentId,data | 校验后整体替换 data（updateContentObject） |
| instantiate_workflow_preset | presetId,contentId,name? | 从当前 Skill 预设取图 → 替换内容占位 → validateGraph → 建工作流；返回 id/名称/节点数 |
| build_workflow | name,graph | validateGraph 不过 → 返回 {ok:false,errors}（循环内自愈重试）；过 → 建 |
| run_workflow | workflowId,itemIndex? | 走 trigger-run（与手动运行完全同路径）；Skill 要求先经用户确认 |
| read_run_results | runId | 汇总 run 状态 + 各步骤输出（媒体给 url） |

## 聊天 UI（阶段 B）

`app/projects/[id]/chat/page.tsx` 重写：`@ai-sdk/react` 的 useChat（新增该依赖）；
渲染 parts——文本、todo 清单卡、内容对象卡（链接内容库）、工作流卡（名称+节点数+
去画布链接）、运行状态卡。历史消息经 GET 端点载入。保持 v0 观感 token。

## 测试（TDD）

- skills：预设图（代入假 contentId）必过 validateGraph；system 片段含关键约定。
- tools：假 db 注入——create_content 非法数据被拒/合法落库；instantiate 替换占位且图合法；
  build_workflow 非法图返回错误清单；run_workflow 走 trigger-run。
- chat store：建会话/追加消息/取历史（假 db）。
- trigger-run 抽取：graph 快照/内容切片/素材切片行为与原路由一致（纯函数部分补测）。

## 验收场景

聊天说「帮我做一集斗破苍穹 30 秒快斗」→ Agent 列 todo → create_content 写入
角色/场景/2 分镜组 → instantiate 两条预设并绑定 → 提示先确认内容库 → 用户说「跑」
→ run_workflow 触发 → read_run_results 汇报。全程流式，产物全过校验。

## 非目标（v1）

MCP 挂载、知识库 RAG、多会话管理、双栏实时画布、用户自定义 Skill、
多 Skill 意图路由的完整 UI。
