// Market(开源共享社区)演示数据 —— 五个可发布维度,GitHub 式 fork/star 与来源血缘

export type MarketKind = "project" | "style" | "knowledge" | "mcp" | "workflow"

export const KIND_META: Record<MarketKind, { label: string; desc: string }> = {
  project: { label: "内容线", desc: "一整套节目:风格 + Agent + 知识库 + 工作流,fork 即可开播" },
  style: { label: "风格预设", desc: "提示词 + 参数 + 引用,让你的 Agent 也这么讲" },
  knowledge: { label: "知识库", desc: "可挂载的精选资料集" },
  mcp: { label: "MCP 工具", desc: "可复用的工具连接" },
  workflow: { label: "工作流模板", desc: "可复用的节点编排流水线" },
}

export interface MarketAuthor {
  name: string
  handle: string
  avatar?: string
}

export interface MarketItem {
  id: string
  kind: MarketKind
  title: string
  summary: string
  cover?: string
  author: MarketAuthor
  tags: string[]
  stars: number
  forks: number
  // 来源血缘:从哪个条目 fork 而来
  forkedFrom?: { id: string; title: string; author: string }
  updatedAt: string
  // 维度专属的小统计
  stat?: string
}

const linmo: MarketAuthor = { name: "林墨", handle: "@linmo", avatar: "/avatar.png" }
const authors: MarketAuthor[] = [
  { name: "苏野", handle: "@suye" },
  { name: "陈星", handle: "@chenxing" },
  { name: "周岚", handle: "@zhoulan" },
  { name: "白川", handle: "@baichuan" },
  { name: "顾屿", handle: "@guyu" },
]

export const MARKET_ITEMS: MarketItem[] = [
  // ---- 内容线 ----
  {
    id: "mk1",
    kind: "project",
    title: "三国 · 第一人称代入",
    summary: "以历史人物第一视角叙事的短视频内容线,语言克制、集集留钩子。含完整风格、知识库与成片工作流。",
    cover: "/results/liubei.png",
    author: linmo,
    tags: ["历史", "第一人称", "竖屏"],
    stars: 2840,
    forks: 612,
    updatedAt: "2 天前",
    stat: "9 集已产出",
  },
  {
    id: "mk2",
    kind: "project",
    title: "深海未解之谜",
    summary: "悬念驱动的科普内容线,冷色调、低语旁白。fork 后替换题材即可开播。",
    cover: "/project-covers/deep-sea.png",
    author: authors[0],
    tags: ["科普", "悬疑", "ASMR"],
    stars: 1560,
    forks: 318,
    updatedAt: "5 天前",
    stat: "6 集已产出",
  },
  {
    id: "mk3",
    kind: "project",
    title: "Google 工程师的一生",
    summary: "第一人称职场纪实,真实、自嘲、有共鸣。适合改造成任意大厂/行业版本。",
    cover: "/project-covers/google-engineer.png",
    author: authors[1],
    tags: ["纪实", "职场", "Vlog"],
    stars: 980,
    forks: 205,
    forkedFrom: { id: "mk1", title: "三国 · 第一人称代入", author: "@linmo" },
    updatedAt: "1 周前",
    stat: "4 集已产出",
  },
  // ---- 风格预设 ----
  {
    id: "mk4",
    kind: "style",
    title: "枭雄独白 · 悲怆叙事",
    summary: "克制、迟暮、带宿命感的第一人称口吻。Temperature 0.8 / Top-P 0.9,附 3 条文风范例。",
    author: linmo,
    tags: ["叙事", "历史感", "悲怆"],
    stars: 1240,
    forks: 430,
    updatedAt: "3 天前",
    stat: "claude-opus-4.6",
  },
  {
    id: "mk5",
    kind: "style",
    title: "深夜电台 · 低语解谜",
    summary: "压低声线、留白、慢节奏的悬念口吻,专为 ASMR 科普设计。",
    author: authors[0],
    tags: ["低语", "悬念", "治愈"],
    stars: 760,
    forks: 188,
    updatedAt: "6 天前",
    stat: "gpt-5.4",
  },
  // ---- 知识库 ----
  {
    id: "mk6",
    kind: "knowledge",
    title: "三国正史资料包",
    summary: "三国志校注、人物关系图谱、220–280 时间线。已切块,挂载即用,核史实不踩坑。",
    author: authors[2],
    tags: ["历史", "正史", "已校对"],
    stars: 1890,
    forks: 540,
    updatedAt: "4 天前",
    stat: "1,340 知识块",
  },
  {
    id: "mk7",
    kind: "knowledge",
    title: "海洋科学冷知识库",
    summary: "深海生物、洋流、沉船档案,带可信来源标注,适合悬念科普。",
    author: authors[3],
    tags: ["科普", "海洋", "带来源"],
    stars: 620,
    forks: 142,
    updatedAt: "1 周前",
    stat: "880 知识块",
  },
  // ---- MCP 工具 ----
  {
    id: "mk8",
    kind: "mcp",
    title: "竖屏成片合成引擎",
    summary: "运镜、字幕、转场、音画对齐一体化合成。输入时间线,输出 1080×1920 成片。",
    author: authors[4],
    tags: ["剪辑", "合成", "竖屏"],
    stars: 2100,
    forks: 388,
    updatedAt: "今天",
    stat: "stdio · 2 工具",
  },
  {
    id: "mk9",
    kind: "mcp",
    title: "多平台一键发布",
    summary: "抖音 / 视频号 / B站 / YouTube Shorts 同步发布与排期,带封面与话题建议。",
    author: authors[1],
    tags: ["发布", "排期", "跨平台"],
    stars: 1430,
    forks: 296,
    updatedAt: "2 天前",
    stat: "HTTP · 2 工具",
  },
  // ---- 工作流模板 ----
  {
    id: "mk10",
    kind: "workflow",
    title: "短视频标准流水线",
    summary: "文案 → 分镜配图 → 配音 → 运镜剪辑 → 成片,5 节点经典编排,适合大多数题材。",
    author: linmo,
    tags: ["标准", "5 节点", "通用"],
    stars: 3200,
    forks: 920,
    updatedAt: "1 天前",
    stat: "5 节点",
  },
  {
    id: "mk11",
    kind: "workflow",
    title: "双线叙事 · 并行成片",
    summary: "两条情节线并行生成再交叉剪辑,适合反转、对比类选题。含并行与汇合节点。",
    author: authors[0],
    tags: ["并行", "高级", "反转"],
    stars: 870,
    forks: 164,
    forkedFrom: { id: "mk10", title: "短视频标准流水线", author: "@linmo" },
    updatedAt: "4 天前",
    stat: "8 节点",
  },
]

export function getMarketItem(id: string) {
  return MARKET_ITEMS.find((m) => m.id === id) ?? MARKET_ITEMS[0]
}

export function relatedItems(item: MarketItem) {
  return MARKET_ITEMS.filter((m) => m.id !== item.id && m.kind === item.kind).slice(0, 3)
}

// 该条目的「被 fork 列表」(血缘下游),演示用
export function forkChildren(id: string) {
  return MARKET_ITEMS.filter((m) => m.forkedFrom?.id === id)
}
