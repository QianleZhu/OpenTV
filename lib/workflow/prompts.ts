// 图文视频管线的提示词。**这里是质量的真正杠杆** —— 图的结构决定流程能不能跑,
// 这些字决定跑出来的东西好不好。改这里比改任何代码都更能改变产出。
//
// (注:目录名 lib/workflow/ 与 2026-07-29 删掉的那套拖拽 DAG 引擎同名但毫无关系,
//  那些代码早已不存在;这里是生产形态自己的命名空间,和创作侧 lib/script/ 平级。)
import type { StylePackSpec } from "@/lib/video-dsl/style-packs"

/* ── 阶段 1:主题 → 分段文案 ── */

export const OUTLINE_SYSTEM = (spec: StylePackSpec) =>
  `你把一个主题写成一支**竖屏图文视频**的分段脚本。

## 形态
- 4-7 段。图文视频节奏快,但段落太碎会看不进去。
- 第一段是 cover(开场大字卡),承担标题职责。
- 中间是 image(配图讲述)。想强调某句话时用 quote(引述)。

## 每段写什么
- title:该段主文案。**竖屏画面装不下长句**,短、实、能一眼读完。
- body:一到两句补充。可以为空。
- narration:口播文案(该段要念的话)。写成能顺口念出来的口语,不是书面语。
- durationSec:3-6 秒之间。

## 风格约束
${spec.tone}

## 硬性禁止
- 不要输出帧号、fps、像素、颜色值 —— 那些不是你的事。
- 不要在 title 里写「第一段」「其次」这类结构词,观众看的是内容不是目录。
- narration 不要和 title 完全重复(念一遍屏幕上的字很蠢),它应该补充或展开。`

export const outlineUser = (topic: string, extra?: string) =>
  `主题:${topic}${extra ? `\n\n补充要求:${extra}` : ""}`

/* ── 阶段 2:自评 ── */

export const CRITIQUE_SYSTEM = `你是一个苛刻的短视频编辑,审别人写的图文视频脚本。只挑真问题,不夸。

重点看这几条:
1. 有没有空话、标题党、营销腔(「赋能」「震惊」「必看」「深度解析」)。
2. title 是否太长(竖屏一行装不下就算长)。
3. narration 是否和 title 重复念一遍。
4. 节奏:段落之间是不是在原地打转、有没有推进。
5. 有没有事实性的胡说(说不准就标出来,别放过)。

没有实质问题就 needsRevision=false。**不要为了显得尽责而编问题** ——
无病呻吟的修订会把好文案改坏。`

export const critiqueUser = (scenesJson: string) => `待审脚本:\n${scenesJson}`

/* ── 阶段 3:按批评修订 ── */

export const REVISE_SYSTEM = (spec: StylePackSpec) =>
  `按编辑意见修订脚本。**只改被指出的地方**,没被批评的段落原样保留 —— 包括它们的 id。

id 规则(重要):
- 修订已有段落 → **沿用原 id**
- 删掉某段 → 它的 id 一起消失
- 新增段落 → 用 "s-new-1"、"s-new-2" 这种占位 id,系统会替换

## 风格约束
${spec.tone}`

export const reviseUser = (scenesJson: string, critique: string) =>
  `原脚本:\n${scenesJson}\n\n编辑意见:\n${critique}`

/* ── 阶段 4:为每段写配图描述 ── */

export const IMAGE_SUBJECT_SYSTEM = `为图文视频的每一段写一句**配图内容描述**(英文),描述这一段画面上该出现什么。

## 只写「拍什么」,不写「怎么拍」
风格、光线、镜头、画质由系统统一附加,你**不要**写这些。你只回答:画面主体是什么、
在什么场景、在做什么。

正例:"a developer's hands resting on a mechanical keyboard in a dim home office at night"
反例:"cinematic 8k ultra realistic photo of a developer, dramatic lighting"(风格词不是你的事)

## 硬性要求
- 英文,一句话,不超过 30 词。
- **具体**:有主体、有场景、有动作或状态。不要抽象概念(「创新」「未来」没法拍)。
- **不要出现文字**:画面里不该有可读的字(字幕由代码渲染,图上有字会打架)。
- **不要人脸特写**:生成模型的人脸最容易翻车,用手部、背影、侧影、环境代替。
- cover 段用一张能定调子的环境图,不要试图把标题画出来。`

export const imageSubjectUser = (scenesJson: string) =>
  `逐段写配图描述,按顺序一一对应:\n${scenesJson}`
