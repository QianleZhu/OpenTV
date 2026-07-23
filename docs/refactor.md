# AI Video OS 架构设计（V1）

> 作者：XXX
> 
> Version：1.0
> 
> 目标：构建下一代 AI 视频创作平台，实现 **Canvas + Node + Agent + Workflow** 的统一架构。

---

# 一、为什么要重构？

## 当前方案

目前项目主要采用：

```
User Request
      │
      ▼
 Planner Agent
      │
      ▼
 LangGraph / Code Workflow
      │
      ▼
 HyperFrame / Video API
      │
      ▼
 Final Video
```

整个流程由 Agent 决定。

Agent：

- 理解需求
- 决定流程
- 调用工具
- 控制执行
- 输出结果

这种方案对于自动化生产十分优秀。

但是在真正体验 LibTV，并深入思考 AI 视频创作之后，我认为：

**它并不是未来 AI 视频产品的最终形态。**

---

# 二、问题分析

## 问题一：Workflow 被隐藏在 Agent 内部

目前 Workflow 实际存在于：

- Prompt
- LangGraph
- Python代码

例如：

```
Prompt

↓

LLM

↓

决定下一步

↓

Tool

↓

继续
```

对于开发者来说：

Workflow 很难维护。

对于用户来说：

Workflow 完全不可见。

---

## 问题二：Agent承担了过多职责

目前 Agent 同时负责：

- Planning
- State
- Memory
- Workflow
- Tool Calling
- Business Logic

最后会变成：

> 一个越来越复杂的 Prompt。

这也是很多 Agent 项目后期越来越难维护的重要原因。

---

## 问题三：Agent 不适合创意工作

视频制作不是：

```
输入需求

↓

输出视频
```

而是：

```
创意

↓

修改

↓

修改

↓

继续修改

↓

最终作品
```

创作者真正需要的是：

**不断控制作品质量。**

而不是：

**一次性生成。**

---

# 三、重新理解 AI 视频

AI 视频实际上有两种完全不同的生产模式。

---

## 第一类：Creative Workflow（创意工作流）

例如：

- AI电影
- AI短剧
- 广告TVC
- MV
- 品牌宣传片

特点：

```
质量 > 效率
```

创作者需要：

- 调整剧本
- 调整人物
- 调整场景
- 调整分镜
- 调整Prompt
- 调整镜头

整个流程：

```
剧本

↓

Review

↓

人物

↓

Review

↓

分镜

↓

Review

↓

视频

↓

Review
```

每一步都需要人工参与。

---

## 第二类：Production Workflow（生产工作流）

例如：

- 营销号
- 新闻号
- 矩阵账号
- 图文视频
- HyperFrame视频

特点：

```
效率 > 创意
```

流程固定：

```
Topic

↓

Search

↓

Summary

↓

Script

↓

HyperFrame

↓

Upload
```

整个过程：

无需人工参与。

Agent一路执行即可。

---

# 四、重要结论

AI 视频不是一种产品。

而是：

两种完全不同的工作流。

| 类型 | Human Review | Workflow |
|------|--------------|----------|
| AI电影 | ✅ | Dynamic Review |
| 广告 | ✅ | Dynamic Review |
| AI短剧 | ✅ | Dynamic Review |
| 营销号 | ❌ | Auto Pipeline |
| 图文视频 | ❌ | Auto Pipeline |

因此：

**产品需要统一底层架构，同时支持两种模式。**

---

# 五、重新定义 Canvas

很多人认为：

Canvas：

就是流程图。

或者：

就是 LangGraph。

我认为：

不是。

Canvas 本质表示的是：

> **整个项目(Project)的状态。**

例如：

```
Project

├── Script

├── Characters

├── Scenes

├── Storyboard

├── Prompt

├── Video

├── Voice

├── Publish
```

Canvas：

负责展示：

整个项目。

而不是：

Agent 思考过程。

---

# 六、重新定义 Workflow

Workflow 不应该由 Agent 临时生成。

Workflow：

应该由产品定义。

例如：

AI电影：

```
Script

↓

Characters

↓

Scenes

↓

Storyboard

↓

Prompt

↓

Video

↓

Edit
```

营销号：

```
Topic

↓

Search

↓

Summary

↓

HyperFrame

↓

Publish
```

Workflow：

稳定。

Node：

可复用。

---

# 七、重新定义 Node

Node 才是整个系统最核心的抽象。

任何能力：

都是 Node。

例如：

- Script Node
- Character Node
- Storyboard Node
- Prompt Node
- Video Node
- Voice Node
- HyperFrame Node
- Publish Node

统一接口：

```ts
interface Node {

    id:string;

    type:string;

    input:any;

    output:any;

    status:NodeStatus;

    execute();

}
```

未来：

增加：

Flux Node

Kling Node

Seedance Node

Veo Node

都不需要修改系统。

---

# 八、重新定义 Agent

这是整个重构最重要的观点。

以前：

```
Agent

↓

Workflow

↓

Node
```

以后：

```
Workflow

↓

Node

↓

Agent
```

Agent：

不是产品。

Agent：

只是 Node 的内部实现。

例如：

Character Node：

```
Character Node

↓

Character Agent

↓

Character JSON
```

Storyboard：

```
Storyboard Node

↓

Storyboard Agent

↓

Storyboard JSON
```

Prompt：

```
Prompt Node

↓

Prompt Agent

↓

Prompt
```

用户不会关心：

里面是不是 Agent。

用户只关心：

这是：

人物节点。

---

# 九、为什么 LibTV 能够成功？

很多人认为：

LibTV：

成功因为：

模型好。

我认为：

不是。

真正原因：

它把：

**Agent 产品化了。**

例如：

不是：

```
AI Agent
```

而是：

```
人物节点
```

不是：

```
Prompt Agent
```

而是：

```
Prompt节点
```

不是：

```
Storyboard Agent
```

而是：

```
Storyboard节点
```

每个节点：

都内置：

大量行业 Prompt。

用户：

不用学习 Prompt。

只需要：

点击：

人物。

分镜。

场景。

即可。

---

# 十、为什么 Agent 不应该生成 Canvas？

我最开始的设计：

```
Planner Agent

↓

动态生成节点

↓

动态生成Workflow

↓

执行
```

后来发现：

体验非常奇怪。

原因：

Agent 今天：

生成：

12个节点。

明天：

生成：

15个节点。

后天：

又删掉几个节点。

整个 Canvas：

一直变化。

用户：

不知道为什么。

实际上：

Canvas：

变成了：

Agent 的思考过程。

而不是：

用户的创作空间。

---

正确方式应该是：

Canvas：

固定。

Node：

固定。

Agent：

修改 Node 数据。

例如：

人物：

```
铁锚号

↓

修改：

更厚重

↓

重新生成人物
```

Storyboard：

```
镜头7

↓

修改：

跳跃攻击

↓

重新生成镜头7
```

而不是：

重新生成整个 Workflow。

---

# 十一、State 才是核心

整个 Canvas：

其实就是：

Project State。

例如：

```
Character

↓

Character JSON

↓

Storyboard

↓

Storyboard JSON

↓

Prompt

↓

Prompt JSON

↓

Video

↓

Video Asset
```

Agent：

负责：

修改 State。

Node：

消费 State。

Canvas：

展示 State。

---

# 十二、Review机制

Creative Workflow：

需要：

Review。

因此：

Node：

增加：

```ts
reviewRequired:boolean
```

例如：

Storyboard：

```
Generate

↓

Waiting Review

↓

Continue
```

营销号：

```
Generate

↓

Continue
```

同一套系统：

支持：

两种模式。

---

# 十三、Execution Engine

LangGraph：

不是产品。

LangGraph：

只是：

Execution Engine。

负责：

- State
- Retry
- Tool Calling
- Memory
- Parallel
- Checkpoint

产品：

应该是：

Canvas。

```
Canvas

↓

Workflow

↓

Execution Engine

↓

LLM

↓

Tools

↓

Video Models
```

因此：

以后：

无论：

LangGraph

Temporal

还是：

自研执行器。

Canvas：

都不用修改。

---

# 十四、整体架构

```
                           AI Video OS

┌──────────────────────────────────────────────┐
│                 Canvas(Project)              │
└──────────────────────────────────────────────┘
                     │
                     ▼
            Workflow Definition
                     │
      ┌──────────────┼──────────────┐
      ▼              ▼              ▼
 Script Node   Character Node   Scene Node
      ▼              ▼              ▼
Storyboard Node  Prompt Node   Voice Node
      ▼              ▼              ▼
 Video Node     HyperFrame Node  Publish Node
                     │
                     ▼
             Execution Engine
        (LangGraph / Temporal)
                     │
                     ▼
              Agent Runtime
                     │
                     ▼
      LLM / MCP / Search / Tools / Video APIs
```

---

# 十五、未来扩展

未来所有能力：

全部都是 Node。

例如：

Video Node：

内部：

```
Router Agent

↓

Kling

↓

Seedance

↓

Veo

↓

Sora
```

Character：

内部：

```
Character Agent

↓

Knowledge

↓

LoRA

↓

Image Model
```

Agent：

可以无限升级。

Node：

永远不变。

---

# 十六、最终结论

整个 AI Video OS 应该遵循以下原则：

## Canvas

负责：

管理项目。

管理状态。

组织创作。

---

## Workflow

负责：

组织 Node。

定义业务流程。

---

## Node

负责：

提供专业能力。

每个 Node：

都是一个产品能力。

---

## Agent

负责：

完成 Node 内部智能。

Agent：

不是产品。

Agent：

只是实现。

---

## Execution Engine

负责：

执行。

调度。

重试。

Checkpoint。

---

## LLM

负责：

生成内容。

不是：

组织产品。

---

# 核心理念

一句话总结：

> **Canvas 是创作者的操作系统；Node 是产品能力；Agent 是节点内部的大脑；Execution Engine 是底层执行器。**

未来 AI 视频产品真正的竞争力，不在于拥有多少 Agent，而在于：

- 是否拥有优秀的 Canvas
- 是否拥有专业的 Node
- 是否拥有稳定的数据结构（State）
- 是否拥有良好的创作体验（Review + Iteration）

Agent 和模型会越来越通用，而 **Canvas + Node + Workflow + State** 才是真正能够沉淀产品壁垒的地方。