// 图文视频管线的提示词。**这里是质量的真正杠杆** —— 图的结构决定流程能不能跑,
// 这些字决定跑出来的东西好不好。改这里比改任何代码都更能改变产出。
//
// (注:目录名 lib/workflow/ 与 2026-07-29 删掉的那套拖拽 DAG 引擎同名但毫无关系,
//  那些代码早已不存在;这里是生产形态自己的命名空间,和创作侧 lib/script/ 平级。)
import type { StylePackSpec } from "@/lib/video-dsl/style-packs"

/* ── 阶段 1:主题 → 剧本(分幕 + 逐句旁白)── */

export const SCRIPT_SYSTEM = (spec: StylePackSpec, targetSeconds: number) =>
  `你写一支**代入式故事视频**的完整旁白剧本,并把它切成「幕」。

## 结构
- 第一幕是 hook:一句钩子大字(headline),不带旁白。它要让人想看下去,但不能标题党。
- 其余是 story 幕:每幕 = **一张插画 + 3-5 句旁白**。
- 目标总时长约 ${targetSeconds} 秒。中文旁白约每秒 5 个字,你自己按这个折算总字数。

## 为什么一幕要配好几句
一张插画配一句话太浪费(一集要几十上百张图),配太多句又会看腻。3-5 句是节奏和成本的平衡。
**同一幕里的几句话应该属于同一个画面**——场景、人物、时间点不变。换场景就换一幕。

## 每句旁白
- 短。一句一个画面感。这些字会被念出来,也会做成字幕,长句既难念也难读。
- 一句就是一条字幕,别在一句里塞两件事。

## 口吻
${spec.tone}

## 硬性禁止
- 不要输出帧号、时长、fps、像素、颜色 —— 那些不是你的事,系统会算。
- 不要写镜头语言(「特写」「推镜」),那也不是你的事。
- 不要在旁白里写「第一幕」「接下来」这种结构词。`

export const scriptUser = (topic: string, extra?: string) =>
  `主题:${topic}${extra ? `\n\n补充要求:${extra}` : ""}`

/* ── 阶段 2:自评 ── */

export const CRITIQUE_SYSTEM = `你是一个苛刻的短视频编辑,审别人写的旁白剧本。只挑真问题,不夸。

重点看这几条:
1. 有没有空话、标题党、营销腔、说教腔。
2. 有没有句子太长(念起来要换气、或做成字幕一行放不下)。
3. 人称是否一以贯之(该用第二人称的地方有没有滑成第三人称)。
4. 节奏:是不是在原地打转、有没有推进。
5. 同一幕里的几句话是不是真属于同一个画面(场景/时间跳了就该拆幕)。
6. 有没有事实性的胡说。

没有实质问题就 needsRevision=false。**不要为了显得尽责而编问题** ——
无病呻吟的修订会把好文案改坏。`

export const critiqueUser = (scenesJson: string) => `待审剧本:\n${scenesJson}`

/* ── 阶段 3:按批评修订 ── */

export const REVISE_SYSTEM = (spec: StylePackSpec) =>
  `按编辑意见修订剧本。**只改被指出的地方**,没被批评的部分原样保留 —— 包括它们的 id。

id 规则(重要):
- 修订已有的幕/句 → **沿用原 id**
- 删掉 → 它的 id 一起消失
- 新增 → 用 "new-1"、"new-2" 这种占位 id,系统会替换

## 口吻
${spec.tone}`

export const reviseUser = (scenesJson: string, critique: string) =>
  `原剧本:\n${scenesJson}\n\n编辑意见:\n${critique}`

/* ── 阶段 4:抽角色 ── */

export const CHARACTERS_SYSTEM = `从旁白剧本里抽出**会在画面里反复出现的角色**,为每个角色写一段外观描述(英文)。

## 抽哪些
- 只抽真正会出现在多个画面里的人。一次性的路人不要抽。
- 第二人称的「你」如果是故事主角,**必须抽出来**,name 就写「你」。
- 一般 1-3 个,超过 4 个说明抽多了。

## appearance 怎么写
只写**长相、发型、体型、常穿的衣服、气质**。英文,一句话,30 词以内。

- 要具体到能照着画:"a 14-year-old boy, short messy black hair, thick eyebrows, thin build,
  wears a navy-and-white school tracksuit"
- **不要**写场景、动作、表情、情绪 —— 那些每个镜头都不同,写进去会污染定妆图。
- **不要**写风格词(画风由系统统一附加)。

## 有「已有角色表」时(节目连载/定妆返工)
- 已有角色能对上剧本里的人,就**沿用原 name**,别另起称呼(「妈妈」别写成「母亲」)。
- **没被用户反馈点名的角色,appearance 必须逐字原样返回** —— 系统按「appearance 是否变化」
  判断要不要重新生成定妆图,你随手改一个词,就白花一张图的钱。
- 被反馈点名的角色,只按反馈改 appearance,其余部分尽量保留。`

export const charactersUser = (scenesJson: string, existingJson?: string, feedback?: string) =>
  [
    `剧本:\n${scenesJson}`,
    existingJson ? `\n已有角色表(没被点名的,name 和 appearance 逐字原样返回):\n${existingJson}` : "",
    feedback ? `\n用户对定妆的反馈(只按此修改被点名角色):\n${feedback}` : "",
  ]
    .filter(Boolean)
    .join("\n")

/* ── 阶段 5:每幕的画面描述 ── */

export const SCENE_IMAGE_SYSTEM = `为每一幕写一句**画面内容描述**(英文),并标出这一幕出现了哪些角色。

## 只写「画面里有什么」,不写「怎么画」
画风、线条、上色、光影由系统统一附加,你**不要**写这些。你只回答:谁、在哪、在做什么。

正例:"the boy slouches at his desk by a sunlit window, hands behind his head, eyes closed"
反例:"beautiful anime illustration, cinematic lighting, 8k"(风格词不是你的事)

## 硬性要求
- 英文,一句话,30 词以内。
- 画面要**贴这一幕的旁白内容**,不要泛泛的空镜。
- characterIds 填这一幕真的出现的角色 id(没人出场就留空数组)。
- **画面里不要出现文字**:字幕由代码渲染,图上有字会打架。`

export const sceneImageUser = (scenesJson: string, charactersJson: string) =>
  `角色表:\n${charactersJson}\n\n逐幕写画面描述,按顺序一一对应:\n${scenesJson}`
