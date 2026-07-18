# Inspira 交接文档 (Handoff)

面向**新的 Claude 会话**。先读 [CLAUDE.md](CLAUDE.md)（项目约定）与
`.claude/.../memory/MEMORY.md`（跨会话记忆，自动加载）。本文补充「最近这段做了什么、
现状、决策、下一步」。日期:2026-07-18。

---

## 1. 这段时间做了什么(一句话)

围绕**规划 Agent → 工作流**这条主线，把「Agent 领域能力 + 工作流可靠搭建 + 页面可视化」
做了一大轮。核心成果:领域技能包 + 意图识别、自由搭图的校验闸、Agent 读图/改图工具、
参数化蓝图预设、页面「从蓝图新建/删除工作流」、图生图、图片/视频预览节点。

## 2. 关键模块与文件

**规划 Agent(chat 层)** `lib/agent/`
- `skills/` 领域**技能包**(Anthropic 渐进式披露):`comic-drama`(漫剧,带 2 个已验证预设)、
  `product-promo`(产品宣传片,带 `promo_shots` 蓝图)、`film`(电影,纯规范)。
  一个技能包 = L1 元数据(whenToUse) + L2 概览(overview) + L3 规范(resources,经
  `read_skill_resource` 按需披露) + 工作流预设(WorkflowPreset)。
- `intent.ts` 意图识别:`pickSkill` 带**意图门**(打招呼/闲聊 → `none` → 不锁定,让 AI 追问需求);
  `resolveSkill` **按对话锁定**领域(存 `ChatSession.skillId`)。`intent-classifier.ts` = 真分类器
  (`generateObject` + zod enum,强制结构化输出)。
- `tools.ts` Agent 的手:plan_todos / create_content / **read_content** / update_content /
  instantiate_workflow_preset / build_workflow / **read_workflow** / **update_workflow** /
  run_workflow / read_run_results / read_skill_resource。
  `processAgentGraph` = 自由搭图三道闸:补 config 默认值 → validateGraph → `findDanglingRequiredInputs`
  (必填输入必连) → `findTemplateIssues`(模板变量 `{{input.X}}` 必须能从上游解析)。
- `system-prompt.ts` 装配:平台契约 + 技能包概览/规范清单 + **config 感知的节点目录** + 项目现状。

**工作流(生产层)** `lib/workflow/`
- `graph.ts` 校验:`validateGraph`(端口/连线)+ `findDanglingRequiredInputs`(必填输入未连线)。
- `nodes/` 节点库。近期新增/改动:`generate-image`(加 `images` 输入 → **图生图**)、
  `preview.ts`(**图片/视频预览节点**,画布上按原始比例看图/播视频)。
- `project-workflows.ts` 多工作流管理:list/create/rename/**delete**(软删)/resolveSelection
  (**不再自动补种默认工作流**,空则返回 null)。
- `template-vars.ts` 模板 `{{}}` 校验 + `findTemplateIssues`。

**页面/接口**
- `app/projects/[id]/workflow/page.tsx` 工作流页;空项目显示「新建入口」空状态。
- `components/project/workflow-switcher.tsx` 切换器:新建 / **从蓝图新建** / 重命名 / **删除**。
- `components/project/workflow-node.tsx` 画布节点渲染(含预览节点媒体、按原始比例)。
- API:`GET /presets`(列蓝图)、`POST /workflows {preset}`(从蓝图实例化,内容可选→骨架)、
  `DELETE /workflows/[id]`。

**内容库** `lib/content/` — 结构化内容对象(schema+data),`content_input` 节点按 `selectorPath`
切片喂工作流。product_promo 模板近期加了 `镜头.衔接`(镜头连贯用)。

## 3. 现状:哪些是真的、哪些是桩

- **真**(经 Evolink 真调 AI):生图、图生视频(首尾帧/参考图)、TTS、agent 文本节点;
  内容库、聊天会话、鉴权、素材上传、SSE 运行观测。
- **桩/缺口**:
  - `compose`(剪辑合成)是**占位桩**——忽略输入、返回假 url,**不做真正的音画合成**(需 ffmpeg 服务)。
  - **没有多片段拼接节点**(N 条 → 1 条整片)。所以现在跑逐镜蓝图,拿到的是**每镜的真图/真视频/真配音**
    (预览可见),不是合成好的整片。
  - **in-app 的规划 Agent 自己搭图质量仍差**(没调教好)——这是用户的核心痛点。目前用**蓝图**
    绕开它出 demo。

## 4. 关键决策(带原因)

- **Agent 模块:薄 TS 图先行,LangGraph 后置**(等真需要中断/断点恢复再上;避免现在重写流协议)。
- **技能包 = 渐进式披露的成熟规范集**,不是一段提示词;规范经 `read_skill_resource` 按需拉。
- **领域按「对话」锁定**,不是项目级(一次对话搭一个工作流)。
- **蓝图(WorkflowPreset)是降低 Agent↔工作流耦合的正解**:把「内容↔工作流」的接线固化一次、
  经测试;Agent 首选实例化蓝图 + 用 read/update_workflow 二次开发,而不是每次凭空搭。
  当前 Claude「充当 Agent 手搭」是**临时的桥**——手搭出的好蓝图/好内容,正是以后**调教 Agent 的范本/eval**。
- **内容库:保留但应「可选」**。一次性简单内容 → Agent 直接把数据内联进工作流(绕开内容库);
  连续/要一致性/要写回的内容(漫剧、连载)→ 内容库不可替代(结构化写回 + 跨集按名字 JOIN 的一致性,
  文件做不好)。`write_file/read_file` 作为 Agent 自由草稿是好的**补充**,不是内容库的替代。

## 5. 下一步(按优先级)

1. **实现 `compose` 真合成 + 加多片段拼接节点** → 才能真出一条完整成片(现在缺这两个)。
2. **调教 in-app 规划 Agent**:让它稳定「实例化蓝图 + 二次开发」,而不是凭空乱搭(用户核心痛点)。
   参考范本:`promo_shots` 蓝图 + 手写的耳机样板内容(见下)。
3. **单元预览**(先跑一镜看好再全量):设计已归档 `docs/specs/2026-07-18-unit-preview-deferred.md`。
4. **真实参考图链路**:product-promo 蓝图现在「生成」英雄图;支持「上传真实产品照 → asset_image
   → img2img」会更贴品牌。
5. **核实 Evolink 生图 img2img 的参数名**:现用 `image_urls`(按参考图生视频的约定推的,**未经文档确认**);
   真机若图生图参考图不生效,改 `lib/ai/evolink.ts` 里该字段名。

## 6. 怎么跑一个 demo(不依赖 in-app Agent)

1. 内容库建一个「产品宣传片/漫剧」内容对象并填好(或让下一个会话像本次一样写好内容灌库)。
2. 工作流页 → **从蓝图新建** → 选蓝图 → 绑定内容 → 创建 → 画布上得到调通的图。
3. 跑 → 每镜的真图/真视频/真配音在**预览节点**上直接看。
   (本次的「静域 Pro · 60s 耳机宣传片」样板内容 + 生成的工作流已按用户要求清库,可照 `promo_shots`
    蓝图 + 相同套路重新生成。)

## 7. 环境坑(务必注意)

- **别在用户 `next dev` 开着时跑 `npm run build`**——两者共用 `.next`,会污染 dev、导致路由 404。
  验证用 `npm run typecheck` + `npx vitest run`。若已污染:停 dev → `rm -rf .next` → 重启 dev。
- **OSS 图片/视频在本地代理 fake-ip 模式下加载不出**(解析到 198.18.x → Next 图片优化器 SSRF 拦截)。
  让代理直连/放行 `*.aliyuncs.com`,或关代理。生产环境无此问题。
- 用 **npm**(唯一 lockfile 是 package-lock.json)。改 schema.prisma 必加 Prisma 迁移。

## 8. 当前 git 状态

近期提交(main 分支,线性):技能包+意图识别 → 校验闸+读改工具 → 蓝图+从蓝图新建+删除工作流
→ 不再补种默认 → 图生图 → 预览节点 → 蓝图升级(英雄图一致性)。项目内容库/工作流/资产已按用户要求**清空**。
