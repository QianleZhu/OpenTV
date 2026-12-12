# 看懂 Next.js 的请求与渲染：SSR、RSC Payload 与 Hydration

> 起因是在本地调试 [OpenTV](https://github.com/) 项目时发现的困惑：明明点了按钮、发了请求，
> 浏览器 DevTools 的 Network 面板里却找不到；而 `next dev` 的终端里却全都有。
> 顺着这条线往下挖，把 Next.js App Router 的渲染机制完整理了一遍。
> 本文以初学者视角记录，所有结论都在 OpenTV 项目里实际验证过。

---

## 一、谜团：请求为什么在 DevTools 里看不到

### 结论先行

**浏览器 DevTools 只显示「浏览器发出」的请求。** Next.js 应用里的请求分三类：

| 发起方 | 典型例子 | DevTools Network | 终端 |
|---|---|---|---|
| 客户端代码的 `fetch` | `fetch('/api/chat')` | ✅ 显示（独立接口） | ✅ 显示 |
| Server Action | 表单 action、客户端直接调的服务端函数 | ✅ 显示（**伪装成页面 POST**） | ✅ 显示 |
| 服务端代码发起的请求 | Server Component 查库、服务端调 AI | ❌ **永远不显示** | ✅ 显示 |

原因很简单：服务端发起的请求从头到尾没经过浏览器——Node 进程直接查数据库、调外部 API，
浏览器只是最后收到了渲染结果。而终端里打印的是「到达 Next 服务器的所有请求」，
DevTools 里只有「浏览器自己发的那部分」，两边天然对不上账。

### Server Action 的「伪装」

Server Action **是**浏览器发出的请求，DevTools 里看得到，只是不好认：

- 列表里名字和页面路径相同（如 `login`）、方法为 `POST`、类型是 `fetch`
- 调用的是哪个 action 藏在 `Next-Action` 请求头里（一串 ID 对应服务端函数）
- 一个页面连点几个按钮，会出现多条同名 POST，靠时间顺序区分

### 判断口诀

> **看代码在哪执行**：`"use client"` 文件里的 `fetch` 一定经过浏览器、一定能看到；
> Server Component、服务端模块里发出的请求只有 Node 知道。
>
> **点链接 = 客户端跳转，敲地址/刷新 = 整页加载**，站内一切导航默认是前者。

排查小技巧：确认录制红点开启、勾选 Preserve log、筛选器切到 Fetch/XHR、
打开面板后再刷新页面（开面板前的请求抓不到）。

---

## 二、`?_rsc=xxx` 是什么

站内点击 `<Link>` 跳转时，Network 里会出现这样的请求：

```
GET /knowledge?_rsc=2fokIpsitqHODLIO
```

- 这个参数是 **Next 自动拼的**，开发者什么都不用配——只要用了 App Router + `<Link>`
- 作用：告诉服务器「别给我 HTML，给我这页的 RSC 数据」
- 那串乱码是缓存指纹，用来区分不同版本的数据，避免拿到旧缓存

同一个 URL，服务器据此返回两种东西：

```
GET /knowledge          → 完整 HTML（整页加载）
GET /knowledge?_rsc=xxx → RSC 数据流（客户端跳转）
```

---

## 三、RSC Payload：一张「施工图纸」

### 它不是 HTML，也不是普通 JSON

RSC payload 是 React 专用的流式序列化格式（内部叫 Flight），本质是
「渲染到一半的组件树」的文本描述。大概长这样：

```
0: {"skills":[{"id":"s1","name":"镜头设计与分镜"}, …]}     ← 查库得到的数据
1: ["$","div",null,{"className":"p-6","children":[
      ["$","h1",null,{"children":"技巧库"}],
      ["$","$L2",null,{"skills":"@0"}]      ← $L2 = 引用客户端组件
   ]}]
2: 客户端组件对应的 JS chunk 编号
```

每一行是一条记录：

- `["$","div",...]` 是**已渲染好的组件输出**——服务器算完直接给结论
- `"@0"`、`"@1"` 是**引用**，指向前面某条记录的数据，支持「留白后补」（流式的底层机制）
- `$L` 开头的引用是客户端组件：payload 只说「这里摆一个客户端组件，props 是这些」，
  浏览器按引用去下载对应 JS chunk——这就是跳转后 Network 里跟着几个 `.js` 请求的原因

### 三种格式的分工

| | 返回内容 | 谁来消费 | 特点 |
|---|---|---|---|
| 整页加载 | HTML | 浏览器解析器 | 人能直接看，但 React 要整个重建 |
| **RSC Payload** | 组件树描述 | 页面上已有的 React 实例 | 能原地合并，不丢滚动位置/输入状态 |
| API JSON | 纯数据 | 手写的代码 | 渲染要客户端自己来（SPA 模式） |

关键区别在**谁渲染**：RSC payload 里连「怎么渲染」都由服务端决定好了，
客户端只做拼装；JSON 则只有数据，渲染逻辑全在浏览器。

---

## 四、整页加载就是 SSR

### 服务器侧：把组件跑成 HTML 流

SSR = 在服务器上把组件执行成 HTML。以一个带慢查询的页面为例：

```tsx
export default async function SkillsPage() {
  return (
    <div>
      <h1>技巧库</h1>
      <Suspense fallback={<ListSkeleton />}>
        <SlowSkillList />   {/* 内部查库，耗时 800ms */}
      </Suspense>
    </div>
  )
}
```

React **不等**慢组件——先把算完的部分发出去，慢的用占位符顶住，结果到了再补发：

```html
<!-- 第 0ms：页面骨架先到，用户已经能看到 -->
<div>
  <h1>技巧库</h1>
  <!--__next_suspense__1__-->          ← 慢组件的「坑位」
  <div class="skeleton">加载中…</div>
</div>

<!-- 第 800ms：查询完成，补发一小段 -->
<ul><li>镜头设计与分镜</li>…</ul>
<script>$RC("_next_suspense_1", ...)</script>   ← 把骨架替换成真实列表
```

第二段**不是完整页面**，只是一块「补丁」+ 一行填坑脚本。这就是流式 SSR：
`GET /skills 200 in 1664ms (next.js: 1579ms, application-code: 85ms)`
里的大头往往是 dev 模式的现场编译，第二次访问就只剩几十毫秒了。

传统 SSR（攒齐再发）vs 流式 SSR：

```
传统：  [服务器等所有查询完成]——800ms 不动——[一次性发完整 HTML] → 用户才看到
流式：  [0ms 骨架已显示]————[800ms 列表补进来]——用户 0ms 就有内容
```

### 浏览器侧：Hydration（注水）

HTML 一到，页面**立刻可见**——但点不动，因为还没有 JS。接下来：

1. HTML 里同时夹带了 RSC payload（藏在 `<script>` 的 `self.__next_f.push(...)` 里）
   和 JS 包链接
2. JS 到位后，React 读 payload 在内存里重建同一棵组件树
3. 虚拟树和页面真实 DOM **逐节点对号**，对上的只挂事件监听——这就是 hydration
4. 页面「活」了；之后所有站内跳转改走 RSC 模式

### HTML 和 RSC Payload 的分工

这是最容易混的地方，用一句话钉死：

> **HTML 是精装好的房子，人能直接住进去（看内容）；
> RSC payload 是这间房的电路图，电工（React）到场后照图把开关插座（事件）接上。**

| 随页面到达的东西 | 作用 | 给谁用 |
|---|---|---|
| HTML 流 | 立刻显示内容 | 浏览器 |
| RSC payload | 让 React 重建虚拟树、完成接管 | 页面上的 React |
| JS 包链接 | 客户端组件的代码 | 同上 |

SSR 时刻 payload **什么都不干**，只是躺在 HTML 里等着——它的消费者是稍后启动的
React。没有它，React 眼里只有一堆 `<div>` 结果，不知道原本是什么组件、props 是什么、
哪些地方要挂交互，只能整页重算。

**RSC payload 是 hydration 和跳转共用的图纸：SSR 时它搭 HTML 的车，
跳转时它自己开车。**

---

## 五、更新永远是「局部手术」

流式 HTML 到达后，后续所有更新都不会全量替换页面：

- **补坑阶段**：补发内容的作用范围被 Suspense 边界框死，只替换坑位里的骨架，
  页面其他部分一个字符不动
- **Hydration**：一个节点都不换，React 只「认领」现有 DOM、挂事件
  （不一致会警告并整树重渲染，那是异常路径）
- **站内跳转**：React 对比新旧树（reconciliation），共用 layout 原地保留
  （滚动位置、输入状态都在），只替换变化的 page 内容
- **只有刷新/地址栏回车**才丢弃整个文档、从头解析新 HTML

一句话：**SSR 流式传过去的 HTML 是底座，之后的补坑、hydration、跳转都是在这个
底座上做局部手术。**

---

## 六、三个名词各自解决什么问题

| 名词 | 解决什么问题 | 一句话 |
|---|---|---|
| **SSR** | 第一屏怎么来 | 服务器渲染出 HTML，浏览器尽快显示内容 |
| **Hydration** | 静态 HTML 怎么变活 | React 认领 DOM、挂事件，交互都在客户端 |
| **RSC Payload** | 跳转和数据更新怎么来 | 已渲染的「图纸」，客户端 React 直接拼装 |

对应到真实项目：落地页是构建期预渲染的静态页；业务页（工作台、技巧库）每次都是
动态 SSR——因为要读 session、查当前用户的数据，天生不可缓存复用。

---

## 七、验证清单（都可以亲手做）

1. **认三类请求**：Network 里 `document` 类型 = 整页加载；同名 `fetch` = RSC 请求；
   独立路径的 `fetch` = 客户端 API 调用
2. **找 Server Action**：点击按钮后出现同名 POST，Payload 里有 `Next-Action` 头
3. **看 RSC payload**：整页请求的 Response 里搜 `__next_f`；
   跳转请求（`?_rsc=`）的 Response 本体就是它
4. **验证局部更新**：站内跳转时 Elements 面板只有 page 子树在变；F5 刷新整棵树重建
5. **看流式补坑**：给慢查询包 `<Suspense>`，Network 里看页面请求分两段到达
