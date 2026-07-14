---
name: delegate-coding-agents
description: 在本项目中，遇到可以外包给本机 CLI 智能体的开发任务时使用——用 agy（Gemini）构建/调整前端界面与样式、动效，用 codex（OpenAI）做代码审查、功能测试与逻辑校验。Claude 负责派活、审查产出、集成、验证构建。这是一份「活文档」：当发现某个工具在某类任务上更强/更弱时，Claude 应当直接更新本文件。
---

# 委派给 CLI 智能体（codex / agy）

本机装了两个可无头调用的智能体 CLI。把**适合它们的子任务**外包出去，能更快更好地完成开发；Claude 始终是「总包」：**派活 → 审查产出 → 集成 → 验证构建**，绝不盲信。

## 何时用谁（按当前观察）

| 任务类型 | 用谁 | 为什么 |
|---|---|---|
| 构建 / 重做 / 调整**前端界面、样式、布局** | **agy（Gemini）** | 前端构建更强；产出的组件能贴合设计 token、布局有想法 |
| **动效**（GSAP / motion、视差、滚动叙事） | **agy** | 同上 |
| 视觉 / 排版 / 配色 / 杂志感等审美向 | **agy** | 同上 |
| **代码审查**（找 bug、设计问题、改进点） | **codex** | 它有专门的非交互 review 模式，擅长正确性审视 |
| **功能测试 / 复现问题 / 写测试** | **codex** | 逻辑与测试更稳 |
| 重构正确性、算法、后端/接口逻辑 | **codex** | 偏工程正确性 |
| 拿不准 / 高风险改动 | 两者都用 | agy 出方案，codex 审一遍 |

> 原则：**前端长相 → agy；代码对不对 → codex。**

## 怎么调用（非交互）

### agy（Gemini）— 前端构建 / 调整
```bash
# 让它产出某个组件的完整代码（推荐：只产代码，Claude 审查后落库）
agy -p "<把完整需求+技术栈+设计token+约束写清楚，要求只输出单个 ```tsx 代码块>" \
  --model "Gemini 3.1 Pro (High)" --add-dir .
```
- `-p` = 非交互打印模式；`--add-dir .` 让它能读本项目上下文；`--model "Gemini 3.1 Pro (High)"` 用更强的模型。
- **模型名要用 `agy models` 列出的「显示名」原样带引号**（如 `"Gemini 3.1 Pro (High)"`、`"Gemini 3.5 Flash (High)"`）。旧的 `gemini-3.1-pro-preview` 这类 ID 已失效，传了会**立刻报错退出 / 卡住不出稿**。
- 真实任务通常要 **30s–几分钟**，用后台运行（`run_in_background`），完成后再读输出文件。
- 默认**让它「只产代码」、Claude 来落库**，不让它直接改仓库（质量/配色一致性可控）。需要它直接改文件时再加 `--dangerously-skip-permissions`，且改完必须 `git diff` 审查。

### codex（OpenAI）— 审查 / 测试 / 逻辑
```bash
codex exec "<要它做的事，如：审查 X 的逻辑、为 Y 写测试并跑通>"   # 非交互执行
codex review                                                  # 对当前仓库改动做代码审查
codex exec review                                             # 同上（exec 子命令形式）
```
- 需要它实际跑命令/改文件时，查 `codex exec --help` 加上对应的 sandbox/审批参数。

## 工作纪律（每次都要做）

1. **派活前**：把上下文喂足——技术栈、设计 token、数据结构、硬约束（见下）、明确的输出格式。它们不一定会主动读全项目。
2. **拿到产出后必审**：是否编译得过、有没有引入新依赖/新颜色、是否违反约束、逻辑对不对。**不盲收。**
3. **集成**：Claude 自己写入文件 / 接进页面。
4. **验证**：`node_modules/.bin/next build`（或 `npm run build`）必须通过；必要时起服务 200 自查。
5. 出问题先自己修；反复不行再换工具或自己写。

## 本项目要传给它们的硬约束（粘贴用）

- 技术栈：Next.js 16 App Router + React 19 + TS；`"use client"` 用于交互组件。
- 设计语言 = **v0/Vercel 高级感：单色中性 + 一个克制蓝色强调**（2026-07 从旧的「暖纸+朱砂」改版）。留白克制、层次靠细边框 + 极轻阴影，不靠重色块。
- 样式：Tailwind v4，只用已有 token，**严禁新颜色 / 十六进制色 / 紫色 / AI 渐变 / 新依赖**。可用 token：
  - 中性：`bg-background`(页面浅灰) `bg-card`(纯白卡片) `bg-paper` `text-ink`(近黑) `text-foreground` `text-muted-foreground`(次级灰) `border-border` `bg-muted` `bg-accent`(浅灰 hover 底) `bg-ink text-paper`(实心黑按钮)
  - **唯一强调蓝**(令牌名历史遗留叫 vermilion,值其实是蓝,只用于 选中/焦点/链接/进行中)：`text-vermilion` `bg-vermilion` `ring-vermilion` `border-vermilion`
  - 语义色：`text-destructive`/`bg-destructive`(删除/错误=红) `text-sage`(成功=绿)
- 卡片惯例：`rounded-xl border border-border bg-card shadow-sm`，hover `hover:border-foreground/20 hover:shadow-md`；标题 `font-semibold tracking-tight`。
- 字体：标题走 `font-heading`（现已指向 Geist 无衬线,**不要衬线**）；标签/端口名/代码 `font-mono`。
- 动画：`motion`（motion/react）克制微动(hover 位移≤2px 或阴影变化,spring ~stiffness 400/damping 30)；`gsap` + `ScrollTrigger`（`registerPlugin` + `gsap.context()` + `ctx.revert()`）。
- 图标 `lucide-react`；图片 `next/image` 且有意义的中文 `alt`。
- 数据从 `lib/*.ts` / 同目录 data 文件 import，不要改数据层。

## 运维注意

- 两个 CLI 都可能跑较久 → 用后台任务，完成后读输出文件提取 ```代码块。
- 安装/产物可能不全（本机 npm 偶发丢文件）→ 集成前核对依赖/文件确实存在。
- `agy` 也叫 gemini 的入口（本机 `gemini` 命令请走 `agy`）。

## 调整记录（Changelog）— 这是活文档，发现更优分工就更新上面表格并在此追加

- 2026-06：首次建立。实测 **agy(gemini-3.1-pro-preview) 做前端组件**（杂志式结果墙、Agent 对话演示）效果好，产物配色守约、一次编译通过。codex 的审查/测试分工为初始判断，待用后回填验证。
- 2026-07：全站改版为 v0 单色 + 克制蓝（详见根 CLAUDE.md「设计语言」段）。已更新上方「硬约束」的配色/字体/卡片惯例——旧的暖纸+朱砂已作废，勿再照抄历史 prompt。
- 2026-07：**模型名格式变了**。`--model gemini-3.1-pro-preview` 已失效（会立刻报错「not recognized」并退出，若在后台会表现为长时间 0 字节不出稿）。现在必须用 `agy models` 的显示名原样带引号，如 `--model "Gemini 3.1 Pro (High)"`。上方示例已改。
- （后续：当某工具在某类任务上明显更好/更差，Claude 直接修改本文件的「何时用谁」表，并在此记录一行观察。）
