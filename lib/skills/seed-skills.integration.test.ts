// 技巧库种子:把从 GitHub 拉取、蒸馏后的提示词手艺写成 PromptSkill 记录(source=github),
// 存进项目技巧库,供用户查看/编辑、Agent 勾选后 read_skill 取用。免费(仅 DB 写),默认跳过。
//   RUN_SEED_SKILLS=go npx vitest run lib/skills/seed-skills.integration.test.ts
// 幂等:按 name 去重,已存在则跳过。项目/用户用现有 IDs(可用 SEED_PROJECT_ID/SEED_USER_ID 覆盖)。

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
const USER_ID = process.env.SEED_USER_ID || "n4rorOLtx0oi4SK57tk3FHOrh3BZvHjs"
const run = process.env.RUN_SEED_SKILLS === "go"

/// 蒸馏后的技巧(name = 元数据标题;description = Agent 判据;body = read_skill 全文)
const SEED_SKILLS: { name: string; description: string; category: string; body: string }[] = [
  {
    name: "电影分镜提示词 · 5 段法",
    description: "写分镜/视频提示词的导演级结构:5 段式 + 硬规则(真实机身镜头名、呼吸感句、同期声、≥2战损瑕疵、留白收尾、禁IP名/空泛词)",
    category: "video",
    body: `# 电影分镜提示词 · 5 段法(shortfilm 手艺蒸馏)

## 5 段结构(每段都写「具体可验证事实」,不写形容词)
1. 核心主题:3-6 个标签,由「镜头类型 → 类型片 → 美学」递进。
2. 人物/主体与场景:材质+形状+一个辨识细节;场景是「活」的(风/雨/烟/光),不是静态背景。
3. 氛围与画质:**用真实机身+镜头名**当美学锚——硬科幻粗粝=Sony Venice+Canon K-35;史诗大场面=IMAX+Panavision C 系列(35mm f/4)。加一个 grade(如 teal 阴影+amber 高光)。
4. 运镜规则:单镜/剪辑 + 景别角度方向 + **呼吸感句(必写)**:"手持拍摄,全程保持极其轻微、如呼吸般的镜头浮动"。
5. 时间线分镜:逐段(时间码 + 画面 + 运镜 + 光影 + 同期声),相邻首尾相接。

## 硬规则(交付前自检)
- **禁空泛词**:电影级/史诗/震撼/4K/超写实/杰作——删掉或换成具体物理效果。
- **必带机身+镜头名**(见上)。
- **必带呼吸感句**(两个限定词都要:极其轻微 + 如呼吸般)。
- **必写声音行**:"仅同期特效音,禁任何 BGM/配乐"(BGM 在合成阶段叠)。
- **≥2 处不完美/战损**:掉漆/油污/划痕/锈蚀……"太干净 = 假"。
- **留白收尾**:别在结尾堆特效/强光/腾空;收在一个克制的画面。
- **禁 IP 名**:Seedance 按视觉像不像判版权——写特征,不写 IP 名(见「组间承接与一致性」)。`,
  },
  {
    name: "Seedance 2.0 · @图片N 参考图机制",
    description: "即梦 Seedance 2.0 参考图生视频的语法与约束:@图片N 映射、时间分段写法、运镜术语、同期声、版权规避",
    category: "video",
    body: `# Seedance 2.0 · 参考图生视频机制(seedance2 手艺蒸馏)

## @ 引用系统(最关键)
- 语法:@图片1..9 / @视频1..3 / @音频1..3;每个引用**明确用途**(如 "参考@图片1的人物形象"、"场景参考@图片3")。
- 我们的生产节点会按 asset 顺序**自动**在提示词最前拼「名字=@图片N」映射行——所以正文里直接用 @图片1 即可。
- 约束:图 ≤9、视频 ≤3、音频 ≤3(合计 ≤15s);单次时长 4-15s;自带音效;禁真人脸素材。

## 提示词结构
[主体/角色] + [场景] + [动作] + [运镜] + [时间分段] + [转场/特效] + [声音] + [风格]。
10s+ 建议**时间分段**:0-3s:… / 3-7s:… / 7-12s:…(每段写足画面+运镜+光影+同期声)。

## 运镜术语(具体,别写"dramatic camera")
推/拉/摇/移/跟/环绕(orbit)/一镜到底;希区柯克变焦(dolly zoom)/低角度仰拍/升格慢镜/撞击同步推进/甩镜。
景别:大远景(建立)→全景→中景→特写→微距。

## 声音
generateAudio 开;提示词明确"仅同期特效音(列出:雨/雷/金属/液压/怪兽咆哮…),禁 BGM/配乐"。

## 常见错误
参考含糊(没说参考什么)/自相矛盾(静态+环绕同段)/一段塞太多/漏 @ 分配/忽略声音。`,
  },
  {
    name: "生图 · 6 层反塑料法",
    description: "写高级不塑料的生图提示词:6 层具体事实结构 + 禁垃圾词 + 物理正确的光/材质/景深(rim光、映环境、次表面散射、大气霾、胶片颗粒、bleach-bypass)",
    category: "image",
    body: `# 生图 · 6 层反塑料法(ai-media-generator 手艺蒸馏)

## 6 层结构(每层 5-8 个「具体事实」token,不是形容词)
1. 主体:材质+形状+一个辨识细节(路人 3 秒认得出)。
2. 动作/姿态:ONE 可视动词(静图写角度/姿态)。
3. 场景:2-4 个具体元素(非空背景,也非 10 元素爆炸)。
4. 光影:方向+质感+光比(如 单硬 key 左斜45°、4:1 高对比、右侧微 rim)。
5. 镜头光学:焦段+光圈+角度(如 35mm f/5.6 微仰英雄机位;100mm macro f/4)。
6. 风格/调色:ONE 风格锚 + 一个 grade。

## 禁垃圾词(每出现一个都在稀释真 token)
电影级 / 超写实 / 杰作 / 震撼 / 完美 / 4K / 8K / 高质量 / 杜绝CG感——删掉,换成具体物理。

## 高级感 = 物理正确(反塑料 8 句,挑 3-5)
- 单向硬光 + 可见衰减 + 光比(**平光是塑料头号元凶**)。
- rim/kicker 逆光把主体从暗背景剥离成 3D(深色底关键)。
- 金属=各向异性拉丝反射 + **映出真实环境**(不是白斑)+ 细微划痕。
- 湿/半透材质=次表面散射 + 菲涅尔边缘。
- 大气霾拉开前中后景(高级画面的隐形 tell)。
- 细腻胶片颗粒 + 自然传感器噪点(**零噪 = CGI 感**)。
- 一处自然瑕疵/不对称磨损(太完美 = 假)。

## 调色配方
teal 阴影 + amber 高光(大片);工业硬派用 bleach-bypass(银盐、去饱和~40%、压黑位、金属硬高光)。
Seedream 4.5:简洁+精确 > 堆华丽词;要显示的文字用双引号;4.0+ 不吃 (word:1.3) 权重语法。`,
  },
  {
    name: "组间承接与跨镜一致性",
    description: "多分镜组短片如何连贯:固定左右站位、承上启下、能量弧线、一致性三锁(参考图/共享头/衔接);及 Seedance 版权规避",
    category: "video",
    body: `# 组间承接与跨镜一致性

## 硬约束:每组独立生成,看不到彼此的帧
所以"用提示词连接"= 写**可对齐的绝对状态**,不是"接上一个"。

## 承接怎么写(每组开头一段【承接与走向】)
- 承接:把开场写成"与上一组结尾同样的姿态/机位/光/能量"(绝对描述)。
- 交棒:结尾写清收在什么状态,给下一组留动势。
- 固定左右站位:全片锁定谁在画左/画右(如 主角恒画右、对手恒画左),出画→入画方向押韵,硬切也连贯。
- 能量弧线:显式承接(如 低谷→触底反击→高潮)。

## 一致性三锁
1. 参考图(定妆图)全组必带 → 主体一致。
2. 共享头(机身+调色+基础设定)每组内联 → 跨镜不色差。
3. 衔接 → 动作/方向/能量承接。

## Seedance 版权规避(重要)
Seedance 按「视觉像不像」判版权,**原创名不够**——造型本身要离具体 IP 足够远(换配色/轮廓/关键特征),写特征、不写 IP 名。`,
  },
]

describe.skipIf(!run)("技巧库种子(免费·DB 写)", () => {
  it("把蒸馏技巧写入项目技巧库(按 name 幂等)", async () => {
    const { prisma } = await import("@/lib/db")
    const { listPromptSkills, createPromptSkill } = await import("./store")

    const existing = new Set((await listPromptSkills(PROJECT_ID, prisma)).map((s) => s.name))
    let created = 0
    for (const s of SEED_SKILLS) {
      if (existing.has(s.name)) continue
      await createPromptSkill(
        { projectId: PROJECT_ID, createdById: USER_ID, source: "github", ...s },
        prisma,
      )
      created++
    }
    const after = await listPromptSkills(PROJECT_ID, prisma)
    // 至少覆盖到全部种子(幂等:重复跑不再新增)
    for (const s of SEED_SKILLS) expect(after.some((r) => r.name === s.name)).toBe(true)
    expect(after.length).toBeGreaterThanOrEqual(SEED_SKILLS.length)
    console.log(`技巧库种子:本次新增 ${created} 条,现共 ${after.length} 条`)
  }, 60_000)
})
