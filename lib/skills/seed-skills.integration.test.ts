// 技巧库种子:把正经的电影制作手艺(web 研究 + 权威来源蒸馏)写成 PromptSkill,存进项目技巧库,
// 供用户查看/编辑、Agent 勾选后 read_skill 取用。免费(仅 DB 写),默认跳过。
//   RUN_SEED_SKILLS=go npx vitest run lib/skills/seed-skills.integration.test.ts
// 策略:先软删项目内 source=github 的旧种子(支持改名/重写),再全量重建。项目/用户用现有 IDs。

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

try {
  const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const PROJECT_ID = process.env.SEED_PROJECT_ID || "cmrg4j6e10001x2pytuatgigk"
const ORG_ID = process.env.SEED_ORG_ID || ""
const USER_ID = process.env.SEED_USER_ID || "n4rorOLtx0oi4SK57tk3FHOrh3BZvHjs"
const run = process.env.RUN_SEED_SKILLS === "go"

/// 正经电影手艺(name/description=展示;whenToUse=Agent 渐进披露判据;body=read_skill 全文)
const SEED_SKILLS: {
  name: string
  description: string
  whenToUse: string
  category: string
  body: string
}[] = [
  {
    name: "镜头设计与分镜(电影摄影语法)",
    description: "为情绪选镜的电影摄影语法:景别对应叙事功能、机位心理、运镜动机、构图、景深。",
    whenToUse:
      "当要为某个情绪/叙事节点选景别、机位角度、运镜、构图,或把一段戏拆成分镜、落成视频提示词时用。",
    category: "video",
    body: `# 镜头设计与分镜(电影摄影语法)

好的分镜 = 用「景别 + 机位角度 + 运镜 + 构图 + 景深」为每个情绪节点选对镜头,而不是为好看堆镜。

## 一、景别(定情绪与信息密度)
- 大远景 EWS:主体渺小于环境 → 地点 / 孤独 / 史诗尺度。
- 全景 WS/LS:全身 + 大量环境 → 人物在世界中的位置、群戏关系。
- 中景 MS(腰以上):最百搭 → 对话 / 动作,兼顾人物与空间。
- 中近景 MCU(胸以上):偏脸但留距离 → 采访、克制情绪。
- 特写 CU(脸充满画面):情绪与反应的主战场 → 关键时刻。
- 大特写 ECU(眼 / 嘴 / 局部):强调一个细节、机械纹理、决定性瞬间。
> 一场戏常由远及近推进(建立 → 关系 → 情绪),或反用制造反差。

## 二、机位角度(定心理关系)
- 平视 = 自然中立;仰拍(低角度)= 力量 / 威压 / 英雄感;俯拍(高角度)= 弱化 / 被审视 / 渺小;
  荷兰角 = 失衡 / 不安 / 危机;顶视鸟瞰 = 尺度 / 命运 / 抽离。

## 三、运镜(必须有动机:跟动作 / 揭信息 / 推情绪,不为炫技)
- 定镜:让表演 / 主体自己说话(也适合喜剧、克制)。
- 推轨 dolly-in = 靠近情绪;dolly-out = 揭示环境 / 孤立。
- 跟拍 tracking(斯坦尼康 / 云台)= 跟随动作、带观众进入。
- 环绕 arc / orbit = 对峙张力、揭示 360° 关系。
- 摇 pan / 俯仰 tilt = 揭示或跟随;手持 = 粗粝 / 纪实 / 紧张;摇臂 crane = 开场 / 收尾大揭示。
- 希区柯克变焦(dolly zoom)= 眩晕 / 心理剧变(慎用)。

## 四、构图
三分法(主体 / 视线落网格交点);引导线导向主体;头顶留白 + 视线留白(别切头、给朝向留空);
前中后景分层 + 大气透视 = 纵深(高级感关键);单人 / 双人 / 过肩 OTS(对话情感)/ POV(看→所见→反应三拍)。

## 五、景深
浅景深 = 隔离主体 / 情绪 / 高级;深景深 = 看清环境多层信息;移焦 rack focus = 一镜内把注意力从 A 转到 B。

## 六、落成提示词
每镜写清:景别 + 角度 + 运镜(方向 / 速度)+ 构图 + 主体动作 + 光影 + 同期声。

来源:StudioBinder《镜头终极指南》(景别叙事功能 / 机位心理 / 运镜应用 / 景深)。`,
  },
  {
    name: "剪辑连贯性与节奏(含组间承接)",
    description: "让多镜像一条连续的戏:180°轴线/30°/动作剪/视线匹配/正反打/画面方向/建立镜/J-L 声桥/节奏与蒙太奇。",
    whenToUse:
      "当多镜或多分镜组要剪得连贯不跳、保持画面方向与空间一致、控制节奏与情绪,或做组与组之间的承接时用。",
    category: "video",
    body: `# 剪辑连贯性与节奏

目标:让一组镜头看起来是「一条连续的戏」,而非拼贴。

## 一、空间连贯(观众不迷向)
- **180° 轴线**:两主体间连一条假想线,机位只待一侧 → 保持左右方向一致,否则人物会「瞬移换位」。
- **30° 规则**:相邻两镜机位至少差 30°,否则成跳切(jump cut)。
- **建立镜(establishing shot)**:先给大景交代地理,再进近景,观众才不迷向。
- **画面方向(screen direction)**:人物 / 运动朝向跨镜一致(出画向右 → 下镜入画向左衔接)。

## 二、无缝剪辑(切点不被察觉)
- **动作剪 / match on action**:在动作进行中切(伸手 → 切近景抓住把手),眼睛跟着动作过切点,几乎察觉不到。
- **视线匹配(eyeline match)**:角色看向画外 → 下一镜给出他所看,方向角度对上。
- **正反打(shot / reverse shot)**:对话场 AB 来回,配合 180° + 视线匹配。

## 三、声音过渡(把硬切粘顺)
- **J-cut**(声先行):下一镜的声音先进来、画面后到;**L-cut**(声延续):上一镜声音延续到下一镜画面。
- 环境声 / 配乐跨切延续。

## 四、节奏与蒙太奇(控情绪)
- 快切 = 紧张 / 急迫(打斗、追逐);长镜 / 慢溶 = 沉静 / 反思。节奏对齐情绪曲线与音乐重拍(卡点)。
- **蒙太奇**:并置两镜产生「1+1>2」的新含义(不求连贯、求意义)——压缩时间、抒情、表达主题。

## 五、组间承接(多分镜组短片,每组独立生成)
因每组看不到彼此的帧,「承接」= 写成**可对齐的绝对状态**:每组开场 = 上一组结尾的姿态 / 机位 / 光 / 能量;
全片固定左右站位;能量弧线显式承接(低谷 → 反击 → 高潮)。不是写「接上一个」。

来源:Wikipedia《连贯剪辑》(180°/30°/动作剪/视线匹配/建立镜/J-L cut)、Fiveable 剪辑连贯性与节奏 / 蒙太奇。`,
  },
  {
    name: "电影布光与调色",
    description: "用光影与色调表达情绪:三点布光、光比 2:1~8:1、软硬光、动机光、色温、高低调、青橙/漂白等调色。",
    whenToUse:
      "当为镜头或定妆图定布光与色调、要用光影表达情绪、或画面平淡缺立体感 / 氛围 / 高级感时用。",
    category: "image",
    body: `# 电影布光与调色

光是情绪的第一语言。**平光(1:1)是廉价感头号元凶** —— 一定给方向 + 光比。

## 一、三点布光(打底,再按戏增减)
- **主光 key**:定方向与情绪的主光源。
- **补光 fill**:控暗部反差(补多 = 柔、补少 = 硬)。
- **轮廓光 / 逆光 back/rim**:把主体从背景剥离出立体感(深色底尤其关键)。

## 二、光比 = 情绪(key : fill)
- 2:1(1 档,柔)= 明快 / 喜剧 / 美妆;4:1(2 档,标准戏剧)= 大部分叙事;
- 8:1 及以上(noir)= 悬疑 / 压抑 / 危机,深黑暗部。

## 三、软硬 / 动机 / 方向
- 硬光 = 硬边阴影、戏剧、硬派;软光(柔光箱 / 漫射)= 柔过渡、美肤 / 高级。
- **动机光(motivated)**:光要有画面内来源(窗 / 灯 / 火 / 屏幕 / 霓虹),画面才可信。
- 侧光 / 侧逆强化质感与立体;顶光 / 底光制造非常规心理。

## 四、色温与调色(定氛围)
- 暖(~3200K)= 亲密 / 怀旧 / 食欲;冷(~5600K+)= 冷峻 / 科技 / 疏离;**冷暖对撞**出高级感。
- 高调(high-key,亮、低反差)= 轻松 / 希望;低调(low-key,暗部为主、高反差)= 悬疑 / 沉重。
- 常用 grade:**青橙**(阴影青、高光暖)大片感;**bleach-bypass**(去饱和、压黑位、金属硬高光)硬派工业;
  用 split-toning「阴影→X、高光→Y」比单写色名精准。

来源:Fiveable 三点布光 / 动机光 / 光比 2:1~8:1;电影布光通识 + aesthetic-grade 配方。`,
  },
  {
    name: "生图 / 画面质感(反 AI 塑料感)",
    description: "生图的摄影级手艺:构图 + DP 级布光配方 + 材质渲染 + 反塑料(单向光/映环境/次表面散射/大气霾/胶片颗粒),禁垃圾词。",
    whenToUse:
      "当写生图(文生图 / 定妆图)提示词,或生成的图显得塑料、廉价、不够高级,需要摄影级构图 + 布光 + 材质时用。",
    category: "image",
    body: `# 生图 / 画面质感(反 AI 塑料感)

**高级 = 物理正确,不是堆形容词。** 禁垃圾词(电影级 / 超写实 / 杰作 / 8K / 杜绝CG感)——它们触发「通用漂亮」、稀释真信息。

## 反 AI 塑料感 8 句(挑 3-5 句写进提示词)
1. 单一有方向的光 + 可见衰减与柔影(平光 = 塑料头号元凶)。
2. 浅景深 + 清晰的对焦平面。
3. 可见表面微纹理:毛孔 / 拉丝 / 织纹 / 一处自然瑕疵。
4. 半透或边缘受光处:次表面散射(SSS)+ 菲涅尔边缘。
5. 细腻胶片颗粒 + 自然传感器噪点(零噪 = CGI 感)。
6. 轻度大气霾拉开前中后景(「贵」的隐形 tell)。
7. 高光要映出真实环境,不是死白色块。
8. 略不完美、非摆拍、自然不对称与磨损。

## 材质:写「光如何与表面互动」,不是「很高级」
- 金属 = 沿纹理各向异性拉丝反射 + 环境倒影 + 细划痕(非白斑)。
- 玻璃 / 液体 = 锐利高光 + 内部折射 + 菲涅尔边缘。
- 皮肤 / 有机 = SSS 微光 + 侧光让纹理现形。

## 打光写成 DP 级配方(方向 + 质感 + 光比)
例:「单硬 key 左斜 45°、4:1 高对比、右侧微 rim 把主体从暗背景剥离」。比「好看的光」有效得多。

## 构图与主体
三分法 / 引导线 / 前中后景分层;主体 = 材质 + 形状 + 一个辨识细节(路人 3 秒认得出)。

来源:Wandering DP 光比、AI 反塑料实践、StudioBinder 构图(经 aesthetic-grade 蒸馏)。`,
  },
  {
    name: "Seedance 2.0 · @图片N 参考图机制",
    description: "即梦 Seedance 2.0 参考图生视频的语法与约束:@图片N 映射、时间分段写法、运镜术语、同期声、版权规避。",
    whenToUse:
      "当用参考图生视频(即梦 Seedance 2.0)、要写 @图片N 映射 / 时间分段 / 运镜 / 同期声,或成片被版权或输入约束卡住时用。",
    category: "video",
    body: `# Seedance 2.0 · 参考图生视频机制

## @ 引用系统(最关键)
- 语法:@图片1..9 / @视频1..3 / @音频1..3;每个引用**明确用途**(如「参考@图片1的人物形象」「场景参考@图片3」)。
- 我们的生产节点会按 asset 上传顺序**自动**在提示词最前拼「名字=@图片N」映射行——正文直接用 @图片1 即可。
- 约束:图 ≤9、视频 ≤3、音频 ≤3(合计 ≤15s);单次时长 4-15s;自带音效;禁真人脸素材。

## 提示词结构
[主体/角色] + [场景] + [动作] + [运镜] + [时间分段] + [转场/特效] + [声音] + [风格]。
10s+ 建议**时间分段**:0-3s:… / 3-7s:… / 7-12s:…(每段写足画面 + 运镜 + 光影 + 同期声)。

## 运镜术语要具体(别写 "dramatic camera")
推 / 拉 / 摇 / 移 / 跟 / 环绕(orbit)/ 一镜到底 / 低角度仰拍 / 升格慢镜 / 撞击同步推进 / 甩镜。

## 声音
generateAudio 开;提示词明确「仅同期特效音(列出:雨 / 雷 / 金属 / 液压 / 怪兽咆哮…),禁 BGM / 配乐」。

## 版权(重要)
Seedance 按「视觉像不像」判版权,**原创名不够**——造型本身要离具体 IP 足够远,写特征、不写 IP 名。

## 常见错误
参考含糊(没说参考什么)/ 自相矛盾(静态 + 环绕同段)/ 一段塞太多 / 漏 @ 分配 / 忽略声音。`,
  },
]

describe.skipIf(!run)("技巧库种子(免费·DB 写:删旧建新)", () => {
  it("软删项目内 source=github 旧种子 → 全量重建正经手艺", async () => {
    const { prisma } = await import("@/lib/db")
    const { listPromptSkills, createPromptSkill, deletePromptSkill } = await import("./store")

    const before = await listPromptSkills(ORG_ID, prisma)
    let removed = 0
    for (const s of before) {
      if (s.source === "github") {
        await deletePromptSkill({ organizationId: ORG_ID, id: s.id }, prisma, new Date())
        removed++
      }
    }
    let created = 0
    for (const s of SEED_SKILLS) {
      await createPromptSkill(
        { organizationId: ORG_ID, createdById: USER_ID, source: "github", ...s },
        prisma,
      )
      created++
    }
    const after = await listPromptSkills(ORG_ID, prisma)
    for (const s of SEED_SKILLS) {
      const row = after.find((r) => r.name === s.name)
      expect(row, `种子 ${s.name} 应存在`).toBeTruthy()
      expect(row?.whenToUse).toBe(s.whenToUse)
    }

    // 开箱即用:默认给本项目/用户的微电影 Agent 勾上这些技巧(enabledSkillIds)
    const { upsertAgentConfig } = await import("@/lib/agent/config-store")
    const enabledIds = after.filter((s) => s.source === "github").map((s) => s.id)
    const config = await upsertAgentConfig(PROJECT_ID, USER_ID, { enabledSkillIds: enabledIds })
    expect(config.enabledSkillIds.sort()).toEqual([...enabledIds].sort())

    console.log(
      `技巧库种子:软删旧 ${removed}、新建 ${created},现共 ${after.length} 条;默认启用 ${enabledIds.length} 条`,
    )
  }, 60_000)
})
