// 演示数据 —— 内部应用各页面共用的 mock 数据(纯前端,不接后端)

export type ProjectStatus = "active" | "draft" | "paused"

export interface Project {
  id: string
  name: string
  topic: string
  cover: string
  status: ProjectStatus
  episodes: number
  drafts: number
  updatedAt: string
  vibe: string[]
}

export const PROJECTS: Project[] = [
  {
    id: "sanguo",
    name: "三国 · 第一人称",
    topic: "以历史人物的第一视角,重讲那些耳熟能详的瞬间。",
    cover: "/results/liubei.png",
    status: "active",
    episodes: 7,
    drafts: 3,
    updatedAt: "2 小时前",
    vibe: ["史诗感", "第一人称", "悲怆"],
  },
  {
    id: "google-life",
    name: "Google 工程师的一生",
    topic: "从入职到 P9,一个普通工程师在大厂的真实切片。",
    cover: "/project-covers/google-engineer.png",
    status: "active",
    episodes: 5,
    drafts: 2,
    updatedAt: "昨天",
    vibe: ["纪实", "冷静", "职场"],
  },
  {
    id: "ai-grad",
    name: "大学毕业生玩转 AI",
    topic: "教零基础的应届生,用 AI 把第一份工作干得漂亮。",
    cover: "/project-covers/ai-grad.png",
    status: "active",
    episodes: 9,
    drafts: 1,
    updatedAt: "3 天前",
    vibe: ["教程", "轻快", "实用"],
  },
  {
    id: "deep-sea",
    name: "深海未解之谜",
    topic: "潜入人类最陌生的疆域,一集一个未解之谜。",
    cover: "/project-covers/deep-sea.png",
    status: "paused",
    episodes: 4,
    drafts: 0,
    updatedAt: "1 周前",
    vibe: ["科普", "悬疑", "氛围"],
  },
  {
    id: "song-food",
    name: "宋朝人的一天三餐",
    topic: "复刻宋代市井饮食,讲一段舌尖上的历史。",
    cover: "/project-covers/song-food.png",
    status: "draft",
    episodes: 0,
    drafts: 6,
    updatedAt: "刚刚",
    vibe: ["美食", "温暖", "考据"],
  },
]

// 充值套餐(占位:定价与汇率待定)。用量明细相关的 mock 已随 /billing 详情页一起下掉——
// 供应商的 /v1/credits 只给「已用 / 剩余」两个总数,拿不到分模型明细,那些图表是永远兑现不了的。
// 以后做用量曲线只能是「按天快照 /v1/credits」的单条线。
export const RECHARGE_PACKAGES = [
  { credits: 10000, price: 100, bonus: 0, popular: false },
  { credits: 50000, price: 480, bonus: 2000, popular: true },
  { credits: 100000, price: 900, bonus: 8000, popular: false },
  { credits: 300000, price: 2500, bonus: 35000, popular: false },
]
