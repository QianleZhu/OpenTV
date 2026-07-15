# 漫剧内容模型:Agent 与工作流共享的「活文档」合同

日期：2026-07-15
状态：已批准，待实现（本切片 = 合同落地；解析器/写回/整章扇出是后续切片）

## 背景与动机

平台面向创作者的多样需求（广告、产品宣传、漫剧…），最难的抽象是
**Agent（规划层）与 workflow（生产层）同时生产/消费同一套内容**。答案不是新机制，
而是一份「合同」：`ContentObject`（schema + data）作为共享的活文档，双方都对着
schema + 点号路径读写。整个系统已经说同一种结构语言（`SchemaFieldRow`），缺的是：

1. 一个把「角色 + 章节 + 分镜 + 引用关系 + 写回字段」合在一起的**漫剧模板**；
2. schema 类型系统里的**媒体字段**（参考图/视频挂在哪、写回落在哪）；
3. **音色注册表**（声音一致性的锚 = 角色.音色 存规范音色 ID）。

## 已确认的产品模型（决策记录）

- **人工闸设在内容上，不在生产里**：剧本+分镜生成 → 人工确认内容库 → 工作流一键
  消费；用户只看结果，按结果微调工作流后重跑。
- **媒体永远由工作流生产**（可复现/可观测/可重跑）；Agent 是作者+总指挥，聊天里的
  直接生图只是一次性草稿，不入库。
- **工作流不做查找**：「分镜有哪些人物、引用哪些素材」由内容层在触发时 JOIN
  （解析器 denormalize，后续切片），把自包含的分镜切片喂给工作流。
- **分镜按「名字」引用角色**（作者自然写法；解析器按名字在 角色[] 里查）。
- **schema 新增媒体字段类型**（image/audio/video）。
- **角色音 v1 = 规范音色 ID 字符串**（来自音色注册表）；克隆音色是后续增强。

## 漫剧 schema（模板 `comic_drama`）

字段角色：✍️=作者/Agent 填 · 🌐=全局锚 · 🔗=引用键 · ⬅️=生产写回（初始空）

```
标题      ✍️  string
画风   🌐 ✍️  string        全剧统一视觉风格，注入每个生图/生视频提示词
角色[]:
  名字   🔗 ✍️  string      分镜的「出场角色」按这个名字引用
  简介      ✍️  string
  外貌      ✍️  string      生成定妆照的提示词素材
  参考图  ⬅️     image       定妆照；角色工作流写回；人物一致性锚
  音色      ✍️  string      规范音色 ID（音色注册表）；声音一致性锚
章节[]:
  标题      ✍️  string
  梗概      ✍️  string
  分镜[]:
    画面描述  ✍️  string
    台词      ✍️  string
    出场角色 🔗 ✍️  string[]  引用 → 角色.名字
    时长秒    ✍️  number
    视频    ⬅️     video      本镜成片；生产写回
  成片    ⬅️     video        整章拼接成片；生产写回
```

## 媒体字段的值形状（合同的关键细节）

**媒体字段的值 = `{ url: string, assetId?, storageKey?, … }` 对象**——与工作流媒体
边上流动的产物同形。理由：内容切片喂给下游节点时无需转换；写回时产物原样落入；
`assetId/storageKey` 保留溯源。空值 = `null`（尚未生产）。

各消费方：
- 表单（内容库）：媒体字段渲染为 URL 输入 + 图片预览（v1；素材选择器接入留后续）。
- Agent 结构化输出：媒体字段映射为 `{url}` 对象 schema（通常 Agent 不产媒体字段——
  ⬅️ 字段是工作流写回的）。
- 解析器（后续切片）：JOIN 出场角色 → 收集 `角色.参考图.url` / `角色.音色`，连同
  🌐 画风拍平成自包含分镜切片。

## 音色注册表（`lib/ai/voice-registry.ts`）

与模型注册表同构：规范音色 ID（内容/节点里存的值）→ 供应商真实音色 ID。
v1 预置几个戏剧常用音色（青年男/苍老男/少女/旁白）。TTS 链路打通音色透传：
tts 节点 voice 选项来自注册表 → gateway `createSpeechTask` 加 `voice` 参数 →
Evolink 请求体加 `voice`。**供应商真实音色 ID 需对照 Evolink 文档校准**（结构先行，
校准只改注册表一处）。

## 实现范围（本切片）

1. `SchemaFieldType` 增加 `"image" | "audio" | "video"`：
   - `lib/workflow/node-spec.ts`（类型）
   - `lib/content/validation.ts`（zod enum）
   - `components/project/schema-fields-editor.tsx`（类型下拉标签）
   - `lib/workflow/nodes/agent.ts` `fieldSchema`：媒体 → `{url}` 对象 schema
   - `components/project/schema-data-form.tsx`：媒体值控件（URL 输入 + image 预览），
     `defaultFor(媒体)` = null
2. 音色注册表 + tts 节点选项 + gateway/evolink `voice` 透传。
3. `CONTENT_TEMPLATES` 新增 `comic_drama` 模板（上述 schema）+ 选择器图标。

## 非目标（后续切片）

- 引用解析器（触发时 JOIN 出场角色 → 参考图/音色）与整章扇出执行模型。
- 生产写回（工作流产物 → 文档字段）。
- Agent 真实化（写剧本进文档）。
- 音色克隆、素材选择器接入媒体字段表单。

## 测试（TDD）

- zod 校验接受媒体类型的 schema 行；全部预置模板通过 zod 校验（交叉验证）。
- `comic_drama` 模板结构断言（顶层字段、角色/分镜的引用键与媒体字段）。
- `buildAgentOutputSchema`：媒体字段 → `{url}` 对象 schema。
- 音色注册表：选项/解析/回落；tts execute 透传解析后的音色；evolink 请求体含 voice。

## 验证

lint / typecheck / `npm test` / `npm run build`；冒烟：内容库新建时能选「漫剧」模板、
媒体字段在表单中可见；tts 节点配置出现注册表音色。
