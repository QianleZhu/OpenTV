// 节点内置预设(对齐 LibTV 那一组「点一下就出结果」的能力:三视图 / 设定图 / 画面推演 / 抽帧…)。
// 都是「以某个节点为源,右侧拉出一个新节点」,产物统一是图片节点,所以共用一套标签 + 参数 UI。
//
// 一条预设 = 说明 + 参数 + 动作,三件套缺一不可:
//   · params 在新节点 composer 的标签上就地调(视图数量 / 抽帧间隔…),不进提示词输入框。
//   · action 决定点「生成」时走哪条路:
//       generate   → buildPrompt(params) 的产物**直接下发给生图模型**(成品提示词)
//       framesGrid → 不调模型,走 ffmpeg 抽帧 + sharp 拼格
//   · defaults 覆盖新节点的出图默认值。
//
// 和技巧库(PromptSkill)的区别——别混:技巧是给 LLM 参考的方法论(Markdown 正文,经
// read_skill 注入「写提示词」那一步),而预设是成品提示词/动作。而且技巧库是工作区级
// 用户内容,预设必须随产品出厂,混用会得到「新建工作区没有三视图能力」的 bug。
//
// 新增一个能力 = 这里加一条。节点 UI 与生成路径都不用动。

export type PresetParam = {
  key: string
  label: string
  options: { value: string; label: string }[]
  /// 缺省值(spawn 时写进 node.data.presetParams)
  default: string
  /// 只在另一个参数取某值时才显示(如「间隔」只对固定抽帧有意义)。
  /// 不做条件显示的话,面板上会摆着一个调了没反应的控件——那就是在骗用户。
  showWhen?: { key: string; equals: string }
}

type PresetBase = {
  key: string
  label: string
  /// composer 里的灰字说明(占据提示词占位符的位置,告诉用户「点击生成」就够了)
  description: string
  /// 挂在哪种节点的菜单上:image = 图片节点「衍生」;video = 视频节点「抽帧」
  source: "image" | "video"
  params: PresetParam[]
  /// 覆盖新节点出图参数(未列的沿用源节点)
  defaults: { aspectRatio?: string; resolution?: string }
}

/// 参考图槽位。多图预设**必须**声明它:提示词里写「参考图中的人物」时,
/// 如果连了两张图,模型根本不知道指哪张。声明了槽位,才能:
///   ① 在 composer 上按顺序标出「图1 = 源图、图2 = 人物参考图」,用户一眼看懂谁替换谁;
///   ② 缺料时禁用发送并说清缺哪一个,而不是白跑一次;
///   ③ 提示词里可以放心写「图1 / 图2」——下发顺序与槽位顺序一致。
/// 顺序即 image_urls 的顺序:source 槽(spawn 时固化的源图)永远在前,link 槽按连线顺序排后。
export type PresetRefSlot = {
  /// 显示名(图N 的 N 由数组下标决定)
  label: string
  /// 来源:source = spawn 时固化的那张源图;link = 需要用户连线进来
  from: "source" | "link"
  /// 没填时给用户的指引
  hint: string
  /// 该槽位偏好由哪个预设的产物来填(预设 key)。spawn 时若画布上正好只有一个这样的节点,
  /// 就自动连上——省掉「拉出来还得自己再连一根线」这一步。多于一个就不猜,交给用户。
  preferFrom?: string
}

/// 生图型:提示词现场合成后下发生图模型
export type GeneratePreset = PresetBase & {
  action: "generate"
  /// 是否必须有源图作参考(图生图)。没有参考图就不给发,免得白等一次失败
  requiresRef: boolean
  /// 参考图槽位(多图预设必填;单图预设省略)
  refSlots?: PresetRefSlot[]
  buildPrompt: (params: Record<string, string>) => string
}

/// 抽帧宫格型:纯本地处理(ffmpeg + sharp),不消耗模型额度
export type FramesGridPreset = PresetBase & { action: "framesGrid" }

export type NodePreset = GeneratePreset | FramesGridPreset

/* ───────────────── 角色多视图设定图 ───────────────── */

const VIEWS_FIVE = "① 正面全身 ② 3/4 侧身全身 ③ 正侧面全身 ④ 背面全身 ⑤ 面部特写(齐肩,正面)"
const VIEWS_THREE = "① 正面全身 ② 正侧面全身 ③ 背面全身"

const charViews: GeneratePreset = {
  key: "charViews",
  label: "角色三视图",
  description: "基于当前图像生成白底多视图设定图(含正面肖像特写)",
  source: "image",
  action: "generate",
  requiresRef: true,
  // 五视图是横排,每个视角只占宽度 1/5——节点默认的 2K 出来每视角不到 400px,
  // 脸和衣服细节全糊、锁不住形象,所以这里强制 4K。
  defaults: { aspectRatio: "16:9", resolution: "4K" },
  params: [
    {
      key: "views",
      label: "视图",
      default: "five",
      options: [
        { value: "five", label: "五视图(含特写)" },
        { value: "three", label: "三视图" },
      ],
    },
    {
      key: "outfit",
      label: "服装",
      default: "keep",
      options: [
        { value: "keep", label: "保持原样" },
        { value: "neutral", label: "中性基础衣" },
      ],
    },
  ],
  buildPrompt: (p) => {
    const five = p.views !== "three"
    // 「中性基础衣」是为换装链路准备的:三视图若带着原来那身衣服,后面再喂穿搭图,
    // 两个参考会在袖长/领型/配色上互相污染(衣服「串味」)。换成素色贴身衣则身形可读、
    // 服装信息为零,不跟穿搭图抢。
    const outfit =
      p.outfit === "neutral"
        ? "服装统一换成中性素色贴身基础衣,不保留原服装的款式与配色"
        : "服装的款式、材质与配色与原图保持一致"
    return [
      `以这张图中的角色为唯一依据,在纯白背景上输出一张${five ? "五" : "三"}视图角色设定图。`,
      `各视角自左至右水平排列、等高对齐、同一比例尺:${five ? VIEWS_FIVE : VIEWS_THREE}。`,
      `统一均匀的正面打光,纯白背景,无阴影、无道具、无文字标注、无分割线。`,
      `${outfit};面部特征、发型、身形比例与肤色在所有视角之间必须完全一致。`,
      `不改设定、不加装饰、不改变画风。`,
    ].join("\n")
  },
}

/* ───────────────── 换人物(保留其余) ───────────────── */

/// 只把人换掉,其余一切不动。短剧定妆、电商换模特都用得上。
///
/// 为什么「只换人」要单独做成一个预设,而不是顺手把衣服也换掉:一次生成只能带一条指令,
/// 而多格拼图里每一格穿的可能是**不同**的衣服(电商穿搭视频就是这样:短裤 → 加T恤 →
/// 换裤子 → 加鞋 → 加包)。实测让 AI 一次性换人换衣的结果是 20 格被套上同一套衣服,
/// 原片的渐进换装被抹平,连「举起来展示、下一镜换上」这个核心动作都失效(手持的那件
/// 也被替换成了身上那套)。所以换装必须逐格进行、且要有「槽位 → 单品图」的映射
/// (见 lib/video-script/templates.ts 穿搭模板里的【服装时间线】);
/// 在那之前,先用这个预设把「换人」这一步稳稳跑通。
const swapModel: GeneratePreset = {
  key: "swapModel",
  label: "换人物(保留其余)",
  description: "只把人物换成参考图里的那个人,服装/姿态/构图/背景全部不动",
  source: "image",
  action: "generate",
  requiresRef: true,
  // 不指定画幅:重绘要跟着源图的比例(宫格图常是竖的),由节点按源图尺寸推断
  defaults: { resolution: "4K" },
  params: [],
  // 两张图,顺序固定:图1 = 待改的那张(spawn 源),图2 = 人物长相的来源(要连线)
  refSlots: [
    { label: "待改的图", from: "source", hint: "从哪张图衍生出来的就是它(抽帧宫格 / 单帧)" },
    {
      label: "人物参考图",
      from: "link",
      hint: "把角色三视图或人物照片连到这个节点的左侧输入点",
      preferFrom: "charViews",
    },
  ],
  buildPrompt: () =>
    [
      "图1 是待修改的画面,图2 是人物参考图。",
      "把图1 里的人物替换成图2 中的那个人:面部特征、发型、肤色、身形比例以图2 为准,",
      "不要混入图1 原有人物的长相。",
      "除人物本身之外,图1 的**其余一切保持原样**——服装(款式、颜色、材质、图案、长短)、",
      "人物身上穿的与手里拿着的衣物、姿态与肢体朝向、景别与构图、背景陈设、光线与色调、画幅,",
      "全部不许改动。**不要采用图2 的服装、姿态与背景**,图2 只提供长相。",
      "如果图1 是一张多格拼图:**逐格处理,每一格各自保留该格原有的服装与手持物**,",
      "不要把各格统一成同一套衣服——各格穿的本来就不一样,那是原片的一部分。",
      "每格左上角的时间戳文字原样保留。",
    ].join(""),
}

/* ───────────────── 画面推演(以源图为参考,推进 / 回溯时间) ───────────────── */

const evolveAfter3: GeneratePreset = {
  key: "evolveAfter3",
  label: "画面推演 · 3秒后",
  description: "基于物理逻辑推演 3 秒后的画面",
  source: "image",
  action: "generate",
  requiresRef: true,
  defaults: {},
  params: [],
  buildPrompt: () =>
    "参考这张图,基于物理逻辑与场景动势,推演 3 秒后的画面:主体动作的自然延续与必然结果(惯性、受力、运动轨迹),环境随之演变(烟尘/水花/光影/碎屑的延续),保持角色、场景、配色与画风完全一致,只推进时间,不改设定。",
}

const evolveBefore5: GeneratePreset = {
  key: "evolveBefore5",
  label: "画面推演 · 5秒前",
  description: "基于物理逻辑回溯 5 秒前的画面",
  source: "image",
  action: "generate",
  requiresRef: true,
  defaults: {},
  params: [],
  buildPrompt: () =>
    "参考这张图,基于物理逻辑,回溯推演 5 秒前的画面:导致当前状态的前一刻(动作起因、主体所处的上一姿态与位置、环境的前序状态),保持角色、场景、配色与画风完全一致,只回溯时间,不改设定。",
}

/* ───────────────── 抽帧宫格(视频 → 一张带时间戳的宫格图) ───────────────── */

const framesGrid: FramesGridPreset = {
  key: "framesGrid",
  label: "抽帧宫格",
  description: "智能选帧(自动去重复画面)后缩小拼成一张带时间戳的宫格图",
  source: "video",
  action: "framesGrid",
  defaults: {},
  params: [
    {
      // 固定间隔:时间轴均匀,能读出「每个状态持续多久」,但静止镜头会抽出一堆重复画面。
      // 智能选帧:走 lib/media/keyframes(感知哈希 + 最远点采样),挑视觉差异最大的帧,
      //   近重复自动早停——转场多的视频用它,每一格都是新信息。
      // 默认智能:固定间隔在静止镜头上会抽出一堆重复画面,白占格子还稀释了信息;
      // 智能选帧每一格都是新画面,时间戳照旧烙上去,节奏信息不丢(间隔不均反而暴露了剪辑点)。
      key: "mode",
      label: "方式",
      default: "smart",
      options: [
        { value: "smart", label: "智能选帧(去重复)" },
        { value: "interval", label: "固定间隔" },
      ],
    },
    {
      key: "interval",
      label: "间隔",
      default: "1",
      showWhen: { key: "mode", equals: "interval" },
      options: [
        { value: "0.5", label: "每 0.5 秒" },
        { value: "1", label: "每 1 秒" },
        { value: "2", label: "每 2 秒" },
        { value: "3", label: "每 3 秒" },
      ],
    },
    {
      // 是**上限**不是配额:去重后不够就少给,不硬凑。网格友好的数字(2×2/3×3/4×4/5×5)
      key: "count",
      label: "上限",
      default: "16",
      showWhen: { key: "mode", equals: "smart" },
      options: [
        { value: "4", label: "最多 4 帧" },
        { value: "9", label: "最多 9 帧" },
        { value: "16", label: "最多 16 帧" },
        { value: "25", label: "最多 25 帧" },
      ],
    },
    {
      // 两把闸的组合档位,数值由真实素材实测定的(见 lib/media/keyframes-calibrate.integration.test.ts):
      // 一条 16s 的快剪穿搭视频,上限 25 时 → 宽松 25 帧 / 标准 22 帧 / 严格 11 帧。
      // 「标准」正好干掉 0.5s 内的重复簇(4.4s、5.1s 那种同姿势连拍),又保住快剪的密度;
      // 时间闸再往上抬(1s)就开始误伤快剪里合法的相邻镜头,所以不设更高的 gap 档。
      key: "dedupe",
      label: "去重",
      default: "standard",
      showWhen: { key: "mode", equals: "smart" },
      options: [
        { value: "loose", label: "宽松(密集快剪)" },
        { value: "standard", label: "标准" },
        { value: "strict", label: "严格(只要明显不同)" },
      ],
    },
    {
      // 不烙时间戳的话,模型拿到一张宫格图**不知道时间轴方向**,顺序信息全丢,
      // 宫格图就退化成一堆无序参考图。默认开。
      key: "stamp",
      label: "时间戳",
      default: "on",
      options: [
        { value: "on", label: "显示" },
        { value: "off", label: "不显示" },
      ],
    },
  ],
}

/// 全部预设(顺序即菜单顺序)
export const NODE_PRESETS: NodePreset[] = [
  charViews,
  swapModel,
  evolveAfter3,
  evolveBefore5,
  framesGrid,
]

/// 某种源节点的「衍生 / 抽帧」菜单里该列哪些
export function presetsForSource(source: "image" | "video"): NodePreset[] {
  return NODE_PRESETS.filter((p) => p.source === source)
}

/// 去重档位 → 选帧参数。两把闸各管一件事:
///   minHamming 管「视觉上够不够不一样」;minGapSec 管「时间上会不会是同一瞬间的连拍」。
/// 只调前者不够:dHash 只有 64 bit 又缩到 9×8 灰度,很难稳定区分「换了姿势」和「同姿势抖一下」,
/// 而「同半秒内的两帧」这条判断与内容无关,当第二把闸更可靠。
export const DEDUPE_LEVELS: Record<string, { minHamming: number; minGapSec: number }> = {
  loose: { minHamming: 5, minGapSec: 0.3 },
  standard: { minHamming: 8, minGapSec: 0.5 },
  strict: { minHamming: 12, minGapSec: 1 },
}

export function dedupeLevel(value?: string | null) {
  return DEDUPE_LEVELS[value ?? ""] ?? DEDUPE_LEVELS.standard
}

/// 节点支持的画幅档(与媒体节点的 ASPECTS 一致)
const ASPECT_CHOICES: [string, number][] = [
  ["16:9", 16 / 9],
  ["9:16", 9 / 16],
  ["1:1", 1],
]

/// 已知源图尺寸时,选最接近的画幅档。
/// 「重绘这张图」类的预设(换模特)必须跟着源图比例走:抽帧宫格常是 1080×1920 的竖图,
/// 按节点默认的 16:9 出图会把整张画面压扁。
export function nearestAspect(width?: number, height?: number): string | undefined {
  if (!width || !height) return undefined
  const target = width / height
  return ASPECT_CHOICES.reduce((best, cur) =>
    Math.abs(Math.log(cur[1] / target)) < Math.abs(Math.log(best[1] / target)) ? cur : best,
  )[0]
}

export function findNodePreset(key?: string | null): NodePreset | undefined {
  return key ? NODE_PRESETS.find((p) => p.key === key) : undefined
}

/// 预设的参数缺省值(spawn 新节点时写进 node.data)
export function defaultPresetParams(preset: NodePreset): Record<string, string> {
  return Object.fromEntries(preset.params.map((p) => [p.key, p.default]))
}

/// 解析参数:缺失 / 非法的一律回落缺省值,老画布少存一个字段也不会崩
export function resolvePresetParams(
  preset: NodePreset,
  params?: Record<string, string> | null,
): Record<string, string> {
  return Object.fromEntries(
    preset.params.map((p) => {
      const v = params?.[p.key]
      return [p.key, p.options.some((o) => o.value === v) ? (v as string) : p.default]
    }),
  )
}

/// 当前参数取值下,该显示哪些参数控件(showWhen 不满足的隐藏)
export function visiblePresetParams(
  preset: NodePreset,
  params?: Record<string, string> | null,
): PresetParam[] {
  const resolved = resolvePresetParams(preset, params)
  return preset.params.filter((p) => !p.showWhen || resolved[p.showWhen.key] === p.showWhen.equals)
}

/// 合成最终提示词(仅生图型预设)
export function buildPresetPrompt(
  preset: GeneratePreset,
  params?: Record<string, string> | null,
): string {
  return preset.buildPrompt(resolvePresetParams(preset, params))
}
