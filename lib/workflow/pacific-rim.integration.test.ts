// 《致敬向·环太平洋》同人短片:以「内容库 + 哑生产工作流」制作(架构:创作 vs 生产分离)。
// 内容库存【定稿视频提示词】;生产工作流零 agent 节点:asset_image(定妆图)→aggregate→
//   content_input→extract(视频提示词/时长)→generate_video_reference。默认全部跳过。
//
//   建内容(免费):        RUN_PR=build   npx vitest run lib/workflow/pacific-rim.integration.test.ts
//   定妆(计费·2 图):     RUN_PR=dress   npx vitest run lib/workflow/pacific-rim.integration.test.ts
//   搭 G1 验证工作流(免费):RUN_PR=wf-g1  npx vitest run lib/workflow/pacific-rim.integration.test.ts
//   跑 G1 单组(计费):     RUN_PR=run-g1 npx vitest run lib/workflow/pacific-rim.integration.test.ts
// 结果写入 PR_OUT。

import { appendFileSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// vitest 不自动加载 .env;prisma/OSS 在模块加载时读 env,故在任何 @/ import 前灌入
try {
  const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const OUT = process.env.PR_OUT || resolve(process.cwd(), "pacific-rim-out.txt")
const PROJECT_ID = process.env.PR_PROJECT_ID || "cmrg4j6e10001x2pytuatgigk"
const USER_ID = process.env.PR_USER_ID || "n4rorOLtx0oi4SK57tk3FHOrh3BZvHjs"
const stage = process.env.RUN_PR ?? ""

function record(line: string) {
  appendFileSync(OUT, line + "\n")
}
function readOut(prefix: string): string {
  try {
    const lines = readFileSync(OUT, "utf8").split("\n")
    const line = [...lines].reverse().find((l) => l.startsWith(prefix + " "))
    return line ? line.slice(prefix.length + 1).trim() : ""
  } catch {
    return ""
  }
}

/* ---------- 全片共享的提示词骨架(每次 Seedance 调用独立,故每组都内联一份) ---------- */

const STYLE =
  "【风格与画质】重型机甲电影,写实科幻史诗,重工业机械与先进科技融合,保留原始机械感与沉重量感,杜绝游戏CG感;" +
  "模拟IMAX胶片摄影机+Panavision C系列镜头(35mm f/4),24fps,动态模糊,变形宽银幕质感;" +
  "好莱坞青橙、低饱和——冷工业青灰为主,叠反应堆炽蓝冷光与火花/警示暖橙点缀,极端冷暖对比,暗部压缩保留细节,浓密体积雾漫射冷光,胶片颗粒;" +
  "运镜缓慢有重量(搏杀段可快剪但每一击方向清晰),手持拍摄全程保持极其轻微、如呼吸般的镜头浮动。"

const ENTITIES =
  "【实体】@图片1=主角机甲「巡岸者号」:蓝灰重装甲人形机甲,高如楼宇,胸口一具巨大双涡轮反应堆(可由暗金属点亮为炽蓝),巨型液压关节、外露活塞、粗铆钉、成束缆管;" +
  "装甲边缘掉漆锈蚀、关节缝渗油污、旧焊疤与弹痕划痕、海盐锈斑,从不平整光洁;运动沉重迟缓,每次抬臂/迈步都伴液压泄压、巨大金属摩擦与伺服低鸣、地面震动。" +
  "@图片2=怪兽「渊蜓」:两栖巨兽,体量大过街区,粗粝湿滑皮肤,脊背与颚部流动蓝绿生物荧光,层叠獠牙,蹼状巨爪,甩动长尾;动作带水生生物的黏滞重量感,受击时荧光爆闪、荧光体液迸溅。"

const SOUND =
  "【音效】仅保留同期特效音(暴雨、雷暴轰鸣、海浪拍击、反应堆低频升压嗡鸣、液压/伺服/齿轮咬合、金属应力、脚步震地、巨兽咆哮等,按画面出现);" +
  "明确不要任何背景音乐/BGM/配乐/旋律。"

const AVOID = "【避免】游戏CG感、塑料感、过曝、多余肢体、数量错误的手指或爪、生硬跳切、真人脸部特写。"

/// 定稿 Seedance 提示词 = 共享骨架 + 组间承接 + 本组时间线。
/// link = 承接上一组结尾状态 + 设定下一组动势(组间连贯的关键;每组独立生成,故写成可对齐的绝对状态 + 固定左右站位)。
const prompt = (link: string, storyboard: string) =>
  [STYLE, ENTITIES, "【承接与走向】" + link, storyboard, SOUND, AVOID].join("\n")

/* ---------- 内容库 schema + data(6 组,每组带定稿视频提示词) ---------- */

const GROUP_SCHEMA = [
  { key: "段落", type: "string", description: "段落名" },
  { key: "音乐", type: "string", description: "对应音乐段落" },
  { key: "时长秒", type: "number", description: "本组时长(4-15)" },
  { key: "参考图", type: "string", description: "本组用到的 @图片N" },
  { key: "衔接", type: "string", description: "组间承接:承上启下的动势/站位/能量(组间连贯的关键)" },
  { key: "视频提示词", type: "string", description: "定稿 Seedance 提示词(工作流直接消费,已含承接)" },
]

const CONTENT_SCHEMA = [
  { key: "片名", type: "string", description: "短片名" },
  { key: "基础设定", type: "string", description: "全片共享实体/场景/声音设定(文档)" },
  { key: "氛围与画质", type: "string", description: "全片锁定的机身+调色(文档)" },
  { key: "负面提示词", type: "string", description: "全片共享负面词(文档)" },
  {
    key: "分镜组",
    type: "array",
    description: "6 分镜组(每组=一次 Seedance 调用 4-15s)",
    items: {
      key: "组",
      type: "object",
      description: "一个分镜组",
      fields: GROUP_SCHEMA.concat([
        { key: "视频", type: "video", description: "生产回写" } as (typeof GROUP_SCHEMA)[number],
      ]),
    },
  },
]

// 组间承接链(承上启下 + 固定左右站位 + 能量弧线);写进每组定稿提示词,也存进「衔接」字段供人审。
const LINK_G1 = "全片开场(无上文)。全片站位约定:机甲恒在画面右侧,巨兽/威胁恒在画面左侧。收尾定格于低角度仰拍、机甲雨中伫立、反应堆稳定炽蓝、视线投向画左远方海平线的巨兽剪影,交棒给 G2。"
const LINK_G2 = "紧接 G1 结尾——机甲仍是那副低角度、雨中伫立的姿态;反应堆由 G1 的稳定炽蓝在 drop 砸下瞬间陡然爆亮(能量升一级)。收尾:机甲头部传感器锁定画左远方(巨兽方向)、蓄势未动,把视线方向交棒给 G3。"
const LINK_G3 = "承 G2 机甲锁定的画左远方——海面正从那个方向炸开、巨兽破水。交手前确立左右站位:机甲踞画右、巨兽踞画左。收尾双物对峙相向、张力凝固,交棒给 G4 开打。"
const LINK_G4 = "承 G3 的对峙站位直接开打——机甲自画右冲向画左的巨兽;能量由势均力敌转为机甲被压制。收尾:机甲被甩尾掀翻、踉跄退向画右半跪、战损加剧(情绪跌到低谷),交棒给 G5 的触底反击。"
const LINK_G5 = "紧接 G4——机甲正是自画右那副半跪低谷撑起、蓄力反击(情绪反转、能量冲向高潮),反应堆过载炽亮。收尾:机甲立画右占上风、蒸汽腾起;巨兽退画左、荧光不稳,交棒给 G6 终结。"
const LINK_G6 = "乘 G5 的上风——机甲(画右)胸口自过载状态聚能到终结蓄势,巨兽(画左)踉跄。能量收束为全片终点:巨兽倒海、荧光熄灭,机甲雨中定格留白。"

const CONTENT_DATA = {
  片名: "致敬向·环太平洋 —— 危险流浪者(巡岸者号)",
  基础设定: ENTITIES + " 场景:暴雨雷暴夜间外海/近海船坞,翻涌黑海、斜雨、周期闪电、体积雾、探照灯光锥,远景霓虹沉城作比例。声音:纯同期SFX,BGM(环太平洋主题)合成阶段叠加,drop 对齐 G2。",
  氛围与画质: STYLE,
  负面提示词: AVOID,
  分镜组: [
    {
      段落: "G1 风暴中苏醒",
      音乐: "铺垫",
      时长秒: 11,
      参考图: "@图片1(机甲) + @图片2(远景剪影)",
      衔接: LINK_G1,
      视频提示词: prompt(
        LINK_G1,
        "【本组·风暴中苏醒 00:00-00:11】" +
          "0-3秒:大远景建立镜,海平线压至下三分,镜头极缓横移掠过翻涌黑色夜海,前中后景以视差不同速度掠过;一道闪电劈落,瞬间照亮远处海面 @图片2 巨兽的庞大剪影(只见轮廓、不露细节),斜雨、体积雾、海浪拍击桩基。" +
          "3-6秒:切 @图片1 胸口双涡轮反应堆特写,庄严缓推向堆芯,反应堆由熄灭暗金属渐透炽蓝辉光,冷光照亮流淌的雨水与关节油污,内压把蒸汽顶出缝隙。" +
          "6-9秒:一组重工业微距特写快速组接,贴近微距跟随并随部件启动轻微推近——液压活塞加压伸出、齿轮咬合、伺服偏转、油泵搏动、缆线绷紧,金属承压应力形变,火花与油污反光,雨顺铆钉流下。" +
          "9-11秒:低角度纪念碑式仰拍 @图片1 整体,缓慢上摇确立体量,机甲在雨中缓缓直起、抬腿、巨足落下溅起大片水花,镜头随地面震动轻颤,反应堆炽蓝稳定跳动;克制收尾——不腾空不强光不爆炸,只有机甲立于雨中、远处巨兽剪影仍在海平线、雨继续砸落。",
      ),
      视频: null,
    },
    {
      段落: "G2 英雄登场",
      音乐: "DROP 砸下",
      时长秒: 10,
      参考图: "@图片1(机甲)",
      衔接: LINK_G2,
      视频提示词: prompt(
        LINK_G2,
        "【本组·英雄登场 00:00-00:10】" +
          "0-3秒:低角度全身,@图片1 自雨幕与浓密体积雾中显形,镜头低角度缓推并极轻上摇,胸口反应堆随节拍炽蓝爆亮、逆光勾出装甲轮廓与流淌雨水,蒸汽自全身关节升腾。" +
          "3-6秒:大远景比例镜,一架救援直升机自前景近处掠过、探照灯扫过机甲装甲,@图片1 在中景巍然不动如山,雨中巨物与人类造物尺度悬殊。" +
          "6-8秒:中景后退跟拍,@图片1 朝镜头缓步逼近,每一步地面震动、水花炸开、装甲板层叠错动、液压泄压。" +
          "8-10秒:@图片1 头部光学传感器特写,极缓推近,传感器由暗转亮锁定远方,雨水在冷光下成高光;克制收尾——不动手,只锁定。",
      ),
      视频: null,
    },
    {
      段落: "G3 巨兽来袭",
      音乐: "驱动",
      时长秒: 12,
      参考图: "@图片1 + @图片2",
      衔接: LINK_G3,
      视频提示词: prompt(
        LINK_G3,
        "【本组·巨兽来袭 00:00-00:12】" +
          "0-4秒:低角度缓摇跟随,海面轰然炸开,@图片2 巨兽自海中拔起、直立咆哮,身躯甩落成吨海水,水墙炸裂充满画面,脊背生物荧光爆亮。" +
          "4-7秒:@图片2 头部特写咆哮,轻微手持加极缓推,獠牙淌水、蓝绿生物荧光在雨中蒸腾,粗粝湿滑皮肤细节。" +
          "7-9秒:中全景,@图片1 偏画右下沉重心、双臂展开摆战斗架势、膝部液压下沉、拳部握紧,装甲板随发力错动,@图片2 虚影在画左景深。" +
          "9-12秒:大远景双物同框,缓慢顺时针环绕使两者始终同框、空间关系清晰,一道闪电劈落照亮两者轮廓,雨幕体积雾居中,张力凝固、结尾渐弱留白半拍。",
      ),
      视频: null,
    },
    {
      段落: "G4 近身缠斗",
      音乐: "驱动·快剪",
      时长秒: 12,
      参考图: "@图片1 + @图片2",
      衔接: LINK_G4,
      视频提示词: prompt(
        LINK_G4,
        "【本组·近身缠斗 00:00-00:12·多机位快剪但每击方向清晰】" +
          "0-3秒:全景转中景,撞击同步推进(命中瞬间镜头前冲一顿再稳),@图片1 肩部压低冲上与 @图片2 轰然相撞、双臂擒抱扭住对方,溅起巨量水花与碎屑。" +
          "3-6秒:近景组接(爪/臂/关节),贴身手持快剪每机位不足一秒、运动方向押韵——@图片2 利爪刮过 @图片1 装甲拉出成串火花,@图片1 液压臂锁住巨兽颈部下压,双方僵力。" +
          "6-9秒:中景跟随出拳的短促横移、命中一顿,@图片1 近身连击肘击膝顶砸向 @图片2 躯干,金属捶肉闷响,荧光体液自伤口迸溅。" +
          "9-12秒:全景,@图片2 甩尾前扑掀翻 @图片1,机甲踉跄退向画右、半跪、一侧装甲被撕开变形、火花迸射油污喷洒,战损明显加剧。",
      ),
      视频: null,
    },
    {
      段落: "G5 重击飞拳",
      音乐: "高潮",
      时长秒: 12,
      参考图: "@图片1 + @图片2",
      衔接: LINK_G5,
      视频提示词: prompt(
        LINK_G5,
        "【本组·重击飞拳 00:00-00:12】" +
          "0-3秒:中近景手臂机构,@图片1 自半跪撑起,缓推加轻微环绕,手臂火箭助推机构层层后拉蓄力,景深处反应堆过载炽亮、能量导入拳部、缆管绷紧发烫、缝隙透出炽蓝。" +
          "3-7秒:全景侧向追拍,关键帧升格慢镜跟随拳的轨迹,@图片1 前臂火箭助推轰然点火、巨拳挟尾焰自画右破雨冲向画左 @图片2,空气被压出扭曲波纹、雨滴被冲开成锥形空洞。" +
          "7-10秒:近景转全景,撞击同步推进、命中瞬间镜头一顿并轻微后坐,巨拳轰中 @图片2 头部,冲击波向四周炸开、荧光体液与碎鳞四溅,@图片2 被打得侧头、身躯撞穿身后一栋沉城残楼。" +
          "10-12秒:中景,@图片1 收拳立于画右、蒸汽自拳部与全身升腾、重心复位,@图片2 踉跄后退、荧光闪烁不稳。",
      ),
      视频: null,
    },
    {
      段落: "G6 终结一击",
      音乐: "收束",
      时长秒: 12,
      参考图: "@图片1 + @图片2",
      衔接: LINK_G6,
      视频提示词: prompt(
        LINK_G6,
        "【本组·终结一击 00:00-00:12】" +
          "0-3秒:全身仰拍,低角度缓推,@图片1 胸口双涡轮反应堆聚能、护板层层展开,炽白蓝能量在胸腔汇聚待发,雨在能量光下被点亮。" +
          "3-6秒:全景侧向,关键帧升格慢镜随能量束推进,决定性一击轰出——炽白蓝等离子束贯穿雨幕命中 @图片2 躯干,巨兽庞体被击穿击溃、荧光剧烈爆闪后转暗。" +
          "6-9秒:大远景,缓摇跟随巨兽坠落,@图片2 庞体自上方轰然倒入翻涌黑海、掀起巨大水墙充满下半画面,脊背生物荧光渐次熄灭、没入雨幕。" +
          "9-12秒:全景转大远景,缓拉加缓慢环绕收在静守大远景,@图片1 雨中伫立占画面下三分、蒸汽自全身升腾、装甲战损斑驳、反应堆炽蓝为画面唯一暖调锚点,远处沉城,雨继续砸落;克制收尾——无胜利pose、无腾空、无强光爆闪,只有伫立与雨。",
      ),
      视频: null,
    },
  ],
}

/* ---------- 定妆图:内容库(生图提示词)+ 生图工作流 ---------- */
// 造型必须离具体 IP 足够远(Seedance 版权过滤对视觉造型判像):
//   机甲=枪铁灰+琥珀单核+独立头部(离 Gipsy);怪兽=深海甲壳/头足类(离哥斯拉)。

// v5:单张英雄照片,火力全开反塑料。核心=雨浇湿金属映真实环境(反塑料第一招)+ 单向硬光+光比
// + 重度不对称战损 + 胶片颗粒/传感器噪点 + 大气霾。禁一切垃圾词(电影级/超写实/杰作/8k)。
const MECHA_IMG_PROMPT =
  "一张夜间实景照片:一具十层楼高的人形重机甲,伫立在暴雨中的近海船坞。" +
  "造型:蓝灰做旧钢装甲的人形机甲,棱角装甲头盔带一道横向发光光学缝;胸口一组巨大的双涡轮反应堆透出炽蓝旋涡冷光;层叠装甲板下露出液压活塞、成束缆管、铆接焊缝。" +
  "表面(关键·反塑料):装甲被雨浇透,水膜顺板面流淌滴落,湿金属映出船坞探照灯、远处霓虹与一道闪电——真实环境倒影,不是死白高光;沿纹理的拉丝金属反射与锐利高光条;掉漆、锈迹条痕、油污、烧灼、凹陷,不对称战损,没有一处光洁表面。" +
  "布光:单一硬冷 key light 自左上斜下、有可见衰减与湿面高光拖尾,4:1 高对比、压暗黑位;反应堆炽蓝作胸前实用光与背侧 rim,把机甲从雨幕分离;远处探照灯作背景实用光。" +
  "氛围:倾盆夜雨、体积雾、飞溅水汽,轻度大气霾拉开前中后景纵深。" +
  "低角度微仰英雄机位,35mm、f/4;Kodak Vision3 500T 底片、细腻胶片颗粒与自然传感器噪点;teal 阴影 + 炽蓝与 amber 高光。" +
  "实拍质感、重工业机械重量感、潮湿肮脏真实。原创机甲,不写任何 IP 名。无文字、水印。16:9。"

const KAIJU_IMG_PROMPT =
  "远古深海巨兽(Kaiju)的角色设定模型页(creature model sheet / turnaround),深灰蓝技术背景带浅网格,同一巨兽的多视图与局部特写并排排布,信息密集、清晰可读,各角度主体保持统一。" +
  "生物设计:体量堪比摩天楼的两栖巨兽,几丁质装甲板与藤壶、珊瑚附着覆盖湿滑肉体,甲壳缝隙与鳃裂搏动蓝绿生物荧光;甲壳质头骨、分节颚须与钳状口器、口周发光诱饵须、发光复眼;不对称四肢——钩爪、一对巨钳、肌肉长尾末端发光尾鳍。" +
  "版面:全身正视图 标注 \"正视图\";全身侧视图 标注 \"侧视图\";全身背视图 标注 \"背视图\";头部特写(颚须、钳口、诱饵须、复眼)标注 \"头部\";口器与獠牙特写 标注 \"口器\";前肢巨钳与钩爪特写 标注 \"前肢\";尾部发光尾鳍特写 标注 \"尾部\"。" +
  "每个标注用简洁白色技术无衬线中文字紧邻对应视图,配细指引线与编号 \"01\" \"02\" \"03\"。" +
  "材质:湿润皮肉次表面散射、边缘菲涅尔、荧光在半透明鳃膜里透出、真实水膜高光而非塑料死白,粗粝纹理与伤疤。均匀柔和的设定图打光,每个视图清晰可读,蓝绿生物荧光作局部自发光。" +
  "4K 原生高解析,精密生物解剖细节,细腻胶片颗粒。原创怪兽(深海甲壳与头足类混合),不写任何 IP 名。16:9。"

const DZ_SCHEMA = [
  { key: "机甲提示词", type: "string", description: "巡岸者号机甲定妆图·生图提示词(可编辑)" },
  { key: "怪兽提示词", type: "string", description: "渊蜓怪兽定妆图·生图提示词(可编辑)" },
]
const DZ_DATA = { 机甲提示词: MECHA_IMG_PROMPT, 怪兽提示词: KAIJU_IMG_PROMPT }

/// 定妆(生图)工作流:专注机甲一张图,同一提示词用两个模型 A/B(seedream vs nano-banana),
/// 一次启动出两张对比,选塑料感更轻的那个。content_input → extract(机甲提示词) → 2×generate_image → 2×preview。零 agent。
function buildDressGraph(dzContentId: string) {
  const nodes = [
    { id: "dz_src", type: "content_input", config: { contentObjectId: dzContentId, selectorPath: "", iterate: false, outputSchema: DZ_SCHEMA } },
    { id: "mecha_p", type: "extract", config: { path: "机甲提示词" } },
    { id: "mecha_sd", type: "generate_image", config: { model: "seedream-4.5", size: "16:9", quality: "4K", timeout: 600 } },
    { id: "mecha_nb", type: "generate_image", config: { model: "nano-banana-2", size: "16:9", quality: "2K", timeout: 600 } },
    { id: "mecha_sd_pv", type: "preview_image", config: {} },
    { id: "mecha_nb_pv", type: "preview_image", config: {} },
  ]
  const edges = [
    { id: "d_e1", source: "dz_src", sourcePort: "output", target: "mecha_p", targetPort: "data" },
    { id: "d_e2", source: "mecha_p", sourcePort: "text", target: "mecha_sd", targetPort: "prompt" },
    { id: "d_e3", source: "mecha_p", sourcePort: "text", target: "mecha_nb", targetPort: "prompt" },
    { id: "d_e4", source: "mecha_sd", sourcePort: "image", target: "mecha_sd_pv", targetPort: "image" },
    { id: "d_e5", source: "mecha_nb", sourcePort: "image", target: "mecha_nb_pv", targetPort: "image" },
  ]
  return { nodes, edges }
}

/* ---------- G1 验证工作流:两张定妆图为参考 → 只跑 G1 一组 ---------- */

function buildG1Graph(contentId: string, mechaAssetId: string, kaijuAssetId: string) {
  const nodes = [
    { id: "ref_mecha", type: "asset_image", config: { assetId: mechaAssetId, label: "巡岸者号" } },
    { id: "ref_kaiju", type: "asset_image", config: { assetId: kaijuAssetId, label: "渊蜓" } },
    { id: "ref_agg", type: "aggregate_image", config: {} },
    {
      id: "g1_src",
      type: "content_input",
      config: { contentObjectId: contentId, selectorPath: "分镜组.0", iterate: false, outputSchema: GROUP_SCHEMA },
    },
    { id: "g1_prompt", type: "extract", config: { path: "视频提示词" } },
    { id: "g1_dur", type: "extract", config: { path: "时长秒" } },
    {
      id: "g1_video",
      type: "generate_video_reference",
      config: { model: "seedance-ref", resolution: "1080p", aspectRatio: "16:9", generateAudio: true, duration: 11, timeout: 900 },
    },
    { id: "g1_pv", type: "preview_video", config: {} },
  ]
  const edges = [
    { id: "e_m", source: "ref_mecha", sourcePort: "image", target: "ref_agg", targetPort: "image1" },
    { id: "e_k", source: "ref_kaiju", sourcePort: "image", target: "ref_agg", targetPort: "image2" },
    { id: "e_imgs", source: "ref_agg", sourcePort: "images", target: "g1_video", targetPort: "images" },
    { id: "e_p", source: "g1_src", sourcePort: "output", target: "g1_prompt", targetPort: "data" },
    { id: "e_d", source: "g1_src", sourcePort: "output", target: "g1_dur", targetPort: "data" },
    { id: "e_pp", source: "g1_prompt", sourcePort: "text", target: "g1_video", targetPort: "prompt" },
    { id: "e_dd", source: "g1_dur", sourcePort: "text", target: "g1_video", targetPort: "duration" },
    { id: "e_pv", source: "g1_video", sourcePort: "video", target: "g1_pv", targetPort: "video" },
  ]
  return { nodes, edges }
}

/* ---------- 阶段 ---------- */

describe.skipIf(stage !== "build")("环太平洋:建内容库(免费)", () => {
  it("创建内容对象(6 组含定稿视频提示词)", async () => {
    const { prisma } = await import("@/lib/db")
    const { createContentObject } = await import("@/lib/content/store")
    const content = await createContentObject(
      {
        projectId: PROJECT_ID,
        createdById: USER_ID,
        name: "致敬向·环太平洋 · 6 分镜组(定稿视频提示词)",
        kind: "kaiju_mecha_film",
        description: "重工业机甲 vs Kaiju · 6 组×~11s · 全片锁定 IMAX+Panavision C 青橙调 · 定稿提示词内联共享头 · 哑生产工作流消费",
        schema: CONTENT_SCHEMA as never,
        data: CONTENT_DATA,
      },
      prisma as never,
    )
    record(`CONTENT_ID ${content.id}`)
    expect(content.id).toBeTruthy()
  }, 120_000)
})

describe.skipIf(stage !== "film-update")("环太平洋:更新 6 组内容(含组间承接)到已有内容对象(免费)", () => {
  it("把最新 schema+data 写回现有影片内容对象(CONTENT_ID 不变)", async () => {
    const { prisma } = await import("@/lib/db")
    const { updateContentObject } = await import("@/lib/content/store")
    const contentId = process.env.PR_CONTENT_ID || readOut("CONTENT_ID")
    expect(contentId, "缺 CONTENT_ID(先跑 build)").toBeTruthy()
    const updated = await updateContentObject(
      { projectId: PROJECT_ID, id: contentId, patch: { schema: CONTENT_SCHEMA as never, data: CONTENT_DATA } },
      prisma as never,
    )
    expect(updated?.id).toBe(contentId)
    record(`FILM_UPDATED ${contentId}`)
  }, 120_000)
})

describe.skipIf(stage !== "dress-content")("环太平洋:建定妆内容(免费)", () => {
  it("创建定妆图提示词内容对象", async () => {
    const { prisma } = await import("@/lib/db")
    const { createContentObject } = await import("@/lib/content/store")
    const content = await createContentObject(
      {
        projectId: PROJECT_ID,
        createdById: USER_ID,
        name: "致敬向·环太平洋 · 定妆图提示词(机甲/怪兽)",
        kind: "kaiju_mecha_dressing",
        description: "巡岸者号机甲 + 渊蜓怪兽 定妆图生图提示词(可编辑);供定妆生图工作流消费",
        schema: DZ_SCHEMA as never,
        data: DZ_DATA,
      },
      prisma as never,
    )
    record(`DZ_CONTENT_ID ${content.id}`)
    expect(content.id).toBeTruthy()
  }, 120_000)
})

describe.skipIf(stage !== "update-dress")("环太平洋:更新定妆提示词到已有内容对象(免费)", () => {
  it("把最新提示词写回现有定妆内容对象(WF_DRESS_ID 不变)", async () => {
    const { prisma } = await import("@/lib/db")
    const { updateContentObject } = await import("@/lib/content/store")
    const dzId = process.env.PR_DZ_CONTENT_ID || readOut("DZ_CONTENT_ID")
    expect(dzId, "缺 DZ_CONTENT_ID(先跑 dress-content)").toBeTruthy()
    const updated = await updateContentObject(
      { projectId: PROJECT_ID, id: dzId, patch: { data: DZ_DATA } },
      prisma as never,
    )
    expect(updated?.id).toBe(dzId)
    record(`DZ_UPDATED ${dzId}`)
  }, 120_000)
})

describe.skipIf(stage !== "update-wf")("环太平洋:更新定妆工作流图到已有定义(免费·WF_DRESS_ID 不变)", () => {
  it("用最新 buildDressGraph 就地更新现有工作流(4K 等)", async () => {
    const { prisma } = await import("@/lib/db")
    const { validateGraph, workflowGraphSchema, findDanglingRequiredInputs } = await import("@/lib/workflow/graph")
    const { buildInitialConfig } = await import("@/lib/workflow/node-catalog")
    const { findTemplateIssues } = await import("@/lib/workflow/template-vars")
    const { autoLayout } = await import("@/lib/workflow/auto-layout")

    const wfId = process.env.PR_WF_DRESS_ID || readOut("WF_DRESS_ID")
    const dzId = process.env.PR_DZ_CONTENT_ID || readOut("DZ_CONTENT_ID")
    expect(wfId, "缺 WF_DRESS_ID").toBeTruthy()
    expect(dzId, "缺 DZ_CONTENT_ID").toBeTruthy()

    const raw = buildDressGraph(dzId)
    const structural = workflowGraphSchema.safeParse(raw)
    expect(structural.success, JSON.stringify(structural.success ? {} : structural.error.issues.slice(0, 5))).toBe(true)
    if (!structural.success) return
    const filled = {
      nodes: structural.data.nodes.map((n) => ({ ...n, config: { ...buildInitialConfig(n.type), ...(n.config ?? {}) } })),
      edges: structural.data.edges,
    }
    const v = validateGraph(filled)
    expect(v.ok, JSON.stringify(v.ok ? {} : v.errors)).toBe(true)
    expect(findDanglingRequiredInputs(filled)).toHaveLength(0)
    expect(findTemplateIssues(filled)).toHaveLength(0)
    const graph = autoLayout(filled)

    await prisma.workflowDefinition.update({ where: { id: wfId }, data: { graph: graph as never } })
    record(`WF_DRESS_UPDATED ${wfId}`)
    expect(wfId).toBeTruthy()
  }, 120_000)
})

describe.skipIf(stage !== "dress-wf")("环太平洋:搭定妆生图工作流(免费)", () => {
  it("校验并落库定妆生图工作流", async () => {
    const { prisma } = await import("@/lib/db")
    const { validateGraph, workflowGraphSchema, findDanglingRequiredInputs } = await import("@/lib/workflow/graph")
    const { buildInitialConfig } = await import("@/lib/workflow/node-catalog")
    const { findTemplateIssues } = await import("@/lib/workflow/template-vars")
    const { autoLayout } = await import("@/lib/workflow/auto-layout")

    const dzId = process.env.PR_DZ_CONTENT_ID || readOut("DZ_CONTENT_ID")
    expect(dzId, "缺 DZ_CONTENT_ID(先跑 dress-content)").toBeTruthy()

    const raw = buildDressGraph(dzId)
    const structural = workflowGraphSchema.safeParse(raw)
    expect(structural.success, JSON.stringify(structural.success ? {} : structural.error.issues.slice(0, 5))).toBe(true)
    if (!structural.success) return
    const filled = {
      nodes: structural.data.nodes.map((n) => ({ ...n, config: { ...buildInitialConfig(n.type), ...(n.config ?? {}) } })),
      edges: structural.data.edges,
    }
    const v = validateGraph(filled)
    expect(v.ok, JSON.stringify(v.ok ? {} : v.errors)).toBe(true)
    const dangling = findDanglingRequiredInputs(filled)
    expect(dangling, JSON.stringify(dangling)).toHaveLength(0)
    const tmpl = findTemplateIssues(filled)
    expect(tmpl, JSON.stringify(tmpl)).toHaveLength(0)
    const graph = autoLayout(filled)

    const wf = await prisma.workflowDefinition.create({
      data: { projectId: PROJECT_ID, createdById: USER_ID, name: "环太平洋 · 定妆生图(机甲+怪兽)", status: "draft", graph: graph as never },
      select: { id: true },
    })
    record(`WF_DRESS_ID ${wf.id}`)
    record(`NODE_COUNT_DRESS ${graph.nodes.length}`)
    expect(wf.id).toBeTruthy()
  }, 120_000)
})

// ★ 由用户亲自启动(计费):RUN_PR=dress-run npx vitest run lib/workflow/pacific-rim.integration.test.ts
describe.skipIf(stage !== "dress-run")("环太平洋:跑定妆生图工作流(计费·用户启动)", () => {
  it("触发定妆工作流 → 轮询到完成 → 汇报两张图 URL", async () => {
    const { prisma } = await import("@/lib/db")
    const { triggerWorkflowRun } = await import("@/lib/workflow/trigger-run")
    const workflowId = process.env.PR_WF_DRESS_ID || readOut("WF_DRESS_ID")
    expect(workflowId, "缺 WF_DRESS_ID(先跑 dress-wf)").toBeTruthy()

    const res = await triggerWorkflowRun({ projectId: PROJECT_ID, workflowId, createdById: USER_ID })
    expect(res.ok, JSON.stringify(res)).toBe(true)
    if (!res.ok) return
    record(`DRESS_RUN_ID ${res.runId}`)

    type RunRow = {
      status: string
      progress: number | null
      error: string | null
      steps: { nodeId: string; nodeType: string; status: string; output: unknown; error: string | null }[]
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const started = Date.now()
    let run: RunRow | null = null
    while (Date.now() - started < 9 * 60_000) {
      run = (await prisma.workflowRun.findUnique({
        where: { id: res.runId },
        select: { status: true, progress: true, error: true, steps: { select: { nodeId: true, nodeType: true, status: true, output: true, error: true } } },
      })) as RunRow | null
      if (!run) throw new Error("run 消失")
      if (["succeeded", "failed", "cancelled", "canceled"].includes(run.status)) break
      await sleep(5000)
    }
    if (!run) throw new Error("no run")

    record(`DRESS_STATUS ${run.status} progress=${run.progress} error=${run.error ?? ""}`)
    const mediaUrlsOf = (output: unknown): string[] => {
      if (!output || typeof output !== "object") return []
      const urls: string[] = []
      for (const value of Object.values(output as Record<string, unknown>)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          const url = item && typeof item === "object" ? (item as { url?: unknown }).url : undefined
          if (typeof url === "string" && /^https?:\/\//.test(url)) urls.push(url)
        }
      }
      return urls
    }
    for (const s of run.steps) {
      const urls = mediaUrlsOf(s.output)
      record(`DRESS_STEP ${s.nodeId} [${s.nodeType}] ${s.status}${s.error ? " ERR:" + s.error : ""}${urls.length ? " " + urls.join(" ") : ""}`)
    }
    expect(run.status).toBe("succeeded")
  }, 600_000)
})

describe.skipIf(stage !== "wf-g1")("环太平洋:搭 G1 验证工作流(免费)", () => {
  it("校验并落库 G1 单组哑工作流", async () => {
    const { prisma } = await import("@/lib/db")
    const { validateGraph, workflowGraphSchema, findDanglingRequiredInputs } = await import("@/lib/workflow/graph")
    const { buildInitialConfig } = await import("@/lib/workflow/node-catalog")
    const { findTemplateIssues } = await import("@/lib/workflow/template-vars")
    const { autoLayout } = await import("@/lib/workflow/auto-layout")

    const contentId = process.env.PR_CONTENT_ID || readOut("CONTENT_ID")
    const mecha = process.env.PR_ASSET_MECHA || readOut("ASSET_MECHA")
    const kaiju = process.env.PR_ASSET_KAIJU || readOut("ASSET_KAIJU")
    expect(contentId, "缺 CONTENT_ID(先跑 build)").toBeTruthy()
    expect(mecha, "缺 ASSET_MECHA(先跑 dress)").toBeTruthy()
    expect(kaiju, "缺 ASSET_KAIJU(先跑 dress)").toBeTruthy()

    const raw = buildG1Graph(contentId, mecha, kaiju)
    const structural = workflowGraphSchema.safeParse(raw)
    expect(structural.success, JSON.stringify(structural.success ? {} : structural.error.issues.slice(0, 5))).toBe(true)
    if (!structural.success) return
    const filled = {
      nodes: structural.data.nodes.map((n) => ({ ...n, config: { ...buildInitialConfig(n.type), ...(n.config ?? {}) } })),
      edges: structural.data.edges,
    }
    const v = validateGraph(filled)
    expect(v.ok, JSON.stringify(v.ok ? {} : v.errors)).toBe(true)
    const dangling = findDanglingRequiredInputs(filled)
    expect(dangling, JSON.stringify(dangling)).toHaveLength(0)
    const tmpl = findTemplateIssues(filled)
    expect(tmpl, JSON.stringify(tmpl)).toHaveLength(0)
    const graph = autoLayout(filled)

    const wf = await prisma.workflowDefinition.create({
      data: { projectId: PROJECT_ID, createdById: USER_ID, name: "环太平洋 · G1 验证(哑生产)", status: "draft", graph: graph as never },
      select: { id: true },
    })
    record(`WF_G1_ID ${wf.id}`)
    record(`NODE_COUNT ${graph.nodes.length}`)
    expect(wf.id).toBeTruthy()
  }, 120_000)
})

describe.skipIf(stage !== "run-g1")("环太平洋:跑 G1 单组(计费)", () => {
  it("触发 G1 工作流 → 轮询到完成 → 汇报媒体产物", async () => {
    const { prisma } = await import("@/lib/db")
    const { triggerWorkflowRun } = await import("@/lib/workflow/trigger-run")

    const workflowId = process.env.PR_WF_G1_ID || readOut("WF_G1_ID")
    expect(workflowId, "缺 WF_G1_ID(先跑 wf-g1)").toBeTruthy()

    const res = await triggerWorkflowRun({ projectId: PROJECT_ID, workflowId, createdById: USER_ID })
    expect(res.ok, JSON.stringify(res)).toBe(true)
    if (!res.ok) return
    record(`RUN_ID ${res.runId}`)

    type RunRow = {
      status: string
      progress: number | null
      error: string | null
      steps: { nodeId: string; nodeType: string; status: string; output: unknown; error: string | null }[]
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const started = Date.now()
    let run: RunRow | null = null
    while (Date.now() - started < 18 * 60_000) {
      run = (await prisma.workflowRun.findUnique({
        where: { id: res.runId },
        select: { status: true, progress: true, error: true, steps: { select: { nodeId: true, nodeType: true, status: true, output: true, error: true } } },
      })) as RunRow | null
      if (!run) throw new Error("run 消失")
      if (["succeeded", "failed", "cancelled", "canceled"].includes(run.status)) break
      await sleep(6000)
    }
    if (!run) throw new Error("no run")

    record(`RUN_STATUS ${run.status} progress=${run.progress} error=${run.error ?? ""}`)
    const mediaUrlsOf = (output: unknown): string[] => {
      if (!output || typeof output !== "object") return []
      const urls: string[] = []
      for (const value of Object.values(output as Record<string, unknown>)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          const url = item && typeof item === "object" ? (item as { url?: unknown }).url : undefined
          if (typeof url === "string" && /^https?:\/\//.test(url)) urls.push(url)
        }
      }
      return urls
    }
    for (const s of run.steps) {
      const urls = mediaUrlsOf(s.output)
      record(`STEP ${s.nodeId} [${s.nodeType}] ${s.status}${s.error ? " ERR:" + s.error : ""}${urls.length ? " " + urls.join(" ") : ""}`)
    }
    expect(run.status).toBe("succeeded")
  }, 1_200_000)
})
