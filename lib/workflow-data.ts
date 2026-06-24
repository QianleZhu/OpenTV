// 工作流无限画布的演示数据(节点 + 连线 + 节点内部状态)

export type NodeKind = "Agent" | "工具" | "触发"
export type RunState = "done" | "running" | "queued" | "idle"
export type NodeIcon =
  | "Sparkles"
  | "FileText"
  | "Image"
  | "AudioLines"
  | "Clapperboard"
  | "Film"
  | "Send"

export interface CanvasNode {
  id: string
  label: string
  kind: NodeKind
  icon: NodeIcon
  state: RunState
  x: number
  y: number
  // 节点内部:正在调用什么、想什么、用到上游什么、产出了什么
  tool: string
  thinking: string
  upstream?: string
  progress?: number
  images?: string[]
  video?: string
  output: { label: string; value: string }[]
}

export interface CanvasEdge {
  from: string
  to: string
}

export const WF_NODES: CanvasNode[] = [
  {
    id: "trigger",
    label: "灵感入口",
    kind: "触发",
    icon: "Sparkles",
    state: "done",
    x: 80,
    y: 280,
    tool: "来自 · Agent 对话",
    thinking: "策划 Agent 把「EP.07 白帝城托孤」这条灵感送进工作流。",
    output: [
      { label: "灵感", value: "EP.07 白帝城托孤" },
      { label: "角度", value: "刘备第一人称临终独白" },
      { label: "钩子", value: "指向关羽,解锁 EP.08" },
    ],
  },
  {
    id: "script",
    label: "写文案",
    kind: "Agent",
    icon: "FileText",
    state: "done",
    x: 400,
    y: 120,
    tool: "调用 · 长文本写作",
    thinking: "代入刘备视角,把「悔、托付、释然」三段情绪铺开,结尾留一句指向关羽的话。",
    upstream: "灵感 EP.07 的角度与钩子",
    output: [
      { label: "开场", value: "「丞相,朕这一生……追的到底是什么?」" },
      { label: "片尾钩子", value: "「云长啊……下一程,换你说。」" },
    ],
  },
  {
    id: "image",
    label: "出画面",
    kind: "Agent",
    icon: "Image",
    state: "running",
    x: 400,
    y: 440,
    progress: 64,
    tool: "调用 · 文生图",
    thinking: "逐句读文案,判断每个镜头的景别、光线与情绪,正在生成第 5/7 个镜头。",
    upstream: "文案 · 临终独白 3 段",
    images: ["/results/liubei.png", "/results/taoyuan.png", "/results/zhugeliang.png"],
    output: [
      { label: "镜头 01", value: "白帝城寝殿 · 烛火将尽 · 低角度仰拍" },
      { label: "镜头 02", value: "桃园结义闪回 · 三人举杯 · 逆光剪影" },
    ],
  },
  {
    id: "voice",
    label: "配音",
    kind: "工具",
    icon: "AudioLines",
    state: "queued",
    x: 740,
    y: 120,
    tool: "调用 · 语音合成",
    thinking: "等待文案定稿后,按情绪曲线挑选迟暮男声,在哽咽处放慢语速。",
    upstream: "文案逐句 + 镜头时长",
    output: [
      { label: "音色", value: "低沉迟暮男声 · 0.92x" },
      { label: "时长", value: "预计 00:48" },
    ],
  },
  {
    id: "edit",
    label: "运镜剪辑",
    kind: "工具",
    icon: "Clapperboard",
    state: "queued",
    x: 740,
    y: 440,
    tool: "调用 · 合成引擎",
    thinking: "等画面与配音齐备后,让运镜节奏跟着情绪曲线走,在钩子处留黑场。",
    upstream: "画面 7 镜 + 配音",
    output: [
      { label: "运镜", value: "缓慢推近 + 闪回快切" },
      { label: "字幕", value: "逐句烧录 · 居中竖排" },
    ],
  },
  {
    id: "final",
    label: "成片",
    kind: "工具",
    icon: "Film",
    state: "idle",
    x: 1060,
    y: 280,
    tool: "调用 · 编码导出",
    thinking: "所有上游就绪后导出竖屏成片,并为下一集解锁片尾钩子。",
    upstream: "剪辑好的时间线",
    video: "/results/liubei.png",
    output: [
      { label: "规格", value: "1080×1920 · H.264" },
      { label: "状态", value: "等待上游完成" },
    ],
  },
]

export const WF_EDGES: CanvasEdge[] = [
  { from: "trigger", to: "script" },
  { from: "trigger", to: "image" },
  { from: "script", to: "voice" },
  { from: "image", to: "edit" },
  { from: "voice", to: "edit" },
  { from: "edit", to: "final" },
]
