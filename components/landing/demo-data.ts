export type Inspiration = {
  ep: string
  role: string
  angle: string
  relation: string
  relationKind: '呼应' | '承接' | '独立'
  hook: string
}

export const USER_PROMPT =
  '接着上一集「夷陵之败」,再往下讲几集吧。垂直叙事、短视频节奏,记得每集留个钩子。'

export const THINKING_STEPS = [
  '回顾这条线:已经讲过 曹操 / 孙权 / 周瑜,上集片尾留了「回到蜀汉」的钩子',
  '核对史实:确认「白帝城托孤」的人物关系与时间线,别讲串了',
  '找钩子:给这集设计一个指向关羽的悬念,让人想追下一集',
  '编排节奏:把接下来三集串成「蜀汉之殇」小弧,集与集相互呼应',
]

export const INSPIRATIONS: Inspiration[] = [
  {
    ep: '07',
    role: '刘备',
    angle: '白帝城托孤 · 一位枭雄临终的第一人称独白',
    relation: '呼应 EP.06 夷陵之败',
    relationKind: '呼应',
    hook: '下期:那个我托付却已先走的二弟',
  },
  {
    ep: '08',
    role: '关羽',
    angle: '败走麦城 · 一个武圣的最后一夜',
    relation: '承接 EP.07 留下的钩子',
    relationKind: '承接',
    hook: '下期:听闻噩耗的三弟会怎样',
  },
  {
    ep: '09',
    role: '张飞',
    angle: '阆中遇刺 · 以怒为刃的人,如何死于怒',
    relation: '独立成篇,各讲各的',
    relationKind: '独立',
    hook: '—',
  },
]

// 节点既可以是会思考、会发散的 Agent,也可以是确定执行的工具。
export type NodeKind = 'Agent' | '工具'

export type WorkflowNode = {
  id: string
  label: string
  kind: NodeKind
  icon: 'FileText' | 'Image' | 'AudioLines' | 'Clapperboard' | 'Film'
  summary: string
  tool: string
  thinking: string
  upstream?: string
  images?: string[]
  video?: string
  output: { label: string; value: string }[]
}

export const NODES: WorkflowNode[] = [
  {
    id: 'script',
    label: '写文案',
    kind: 'Agent',
    icon: 'FileText',
    summary: '以刘备第一人称写临终独白,埋下指向关羽的钩子。',
    tool: '调用 · 长文本写作',
    thinking: '代入刘备的视角,把「悔、托付、释然」三段情绪铺开,结尾留一句指向关羽的话。',
    upstream: '灵感 EP.07 的角度与钩子',
    output: [
      { label: '开场', value: '「丞相,朕这一生……追的到底是什么?」' },
      {
        label: '正文节选',
        value:
          '火烧连营那夜,朕终于明白:朕输的不是陆逊,是那个再也回不来的、桃园里举杯的下午。',
      },
      { label: '片尾钩子', value: '「云长啊……下一程,换你说。」' },
    ],
  },
  {
    id: 'image',
    label: '出画面',
    kind: 'Agent',
    icon: 'Image',
    summary: '把文案拆成镜头,为每个镜头写画面描述并生成画面。',
    tool: '调用 · 文生图',
    thinking: '逐句读文案,判断每个镜头的景别、光线与情绪,再生成对应画面。',
    upstream: '文案 · 临终独白 3 段',
    images: ['/results/liubei.png', '/results/taoyuan.png', '/results/zhugeliang.png'],
    output: [
      { label: '镜头 01', value: '白帝城寝殿 · 烛火将尽 · 低角度仰拍,暖色调' },
      { label: '镜头 02', value: '回忆闪回 · 桃园结义 · 三人举杯,逆光剪影' },
      { label: '镜头 07', value: '空荡的甲胄特写 · 冷色 · 留白构图,承接钩子' },
    ],
  },
  {
    id: 'voice',
    label: '配音',
    kind: '工具',
    icon: 'AudioLines',
    summary: '为文案匹配音色与节奏,合成旁白配音。',
    tool: '调用 · 语音合成',
    thinking: '按情绪曲线挑选迟暮男声,在停顿与哽咽处放慢语速。',
    upstream: '文案逐句 + 镜头时长',
    output: [
      { label: '音色', value: '低沉、迟暮的男声 · 语速 0.92x' },
      { label: '情绪曲线', value: '克制 → 哽咽 → 释然 → 留白' },
      { label: '时长', value: '00:48 / 适配竖屏短视频' },
    ],
  },
  {
    id: 'edit',
    label: '运镜剪辑',
    kind: '工具',
    icon: 'Clapperboard',
    summary: '把画面序列 + 配音 + 字幕对齐,合成时间线。',
    tool: '调用 · 合成引擎',
    thinking: '让运镜节奏跟着情绪曲线走,在钩子处留一段黑场。',
    upstream: '画面 7 镜 + 配音 00:48',
    output: [
      { label: '运镜', value: '缓慢推近(Ken Burns)+ 闪回处快切' },
      { label: '节奏', value: '与情绪曲线对齐 · 钩子处留 1.2s 黑场' },
      { label: '字幕', value: '文案逐句烧录 · 居中竖排' },
    ],
  },
  {
    id: 'final',
    label: '成片',
    kind: '工具',
    icon: 'Film',
    summary: '导出一条可直接发布的竖屏短视频。',
    tool: '调用 · 编码导出',
    thinking: '导出竖屏成片,并为下一集解锁片尾留下的钩子。',
    upstream: '剪辑好的时间线',
    video: '/results/liubei.png',
    output: [
      { label: '规格', value: '1080×1920 · 00:48 · H.264' },
      { label: '标题', value: 'EP.07 白帝城托孤|那个下午,再也回不来了' },
      { label: '状态', value: '已完成 · 等待发布 · 已为 EP.08 解锁钩子' },
    ],
  },
]
