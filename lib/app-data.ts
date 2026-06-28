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

// 积分账户
export const CREDIT_ACCOUNT = {
  balance: 48230,
  monthlyGranted: 60000,
  monthlyUsed: 38750,
  // 1 元 = 100 积分(示例汇率)
  rmbRate: 100,
}

export const RECHARGE_PACKAGES = [
  { credits: 10000, price: 100, bonus: 0, popular: false },
  { credits: 50000, price: 480, bonus: 2000, popular: true },
  { credits: 100000, price: 900, bonus: 8000, popular: false },
  { credits: 300000, price: 2500, bonus: 35000, popular: false },
]

// 13 个模型 —— 配色 + 显示名(用于堆叠柱状图)
export const MODELS = [
  { key: "gemini-3-pro-image", name: "gemini-3-pro-image-preview", color: "oklch(0.6 0.17 255)" },
  { key: "gemini-3-5-flash", name: "gemini-3.5-flash", color: "oklch(0.62 0.13 165)" },
  { key: "gemini-3-1-flash-image", name: "gemini-3.1-flash-image", color: "oklch(0.55 0.18 33)" },
  { key: "gemini-3-1-pro", name: "gemini-3.1-pro-preview", color: "oklch(0.72 0.14 70)" },
  { key: "gemini-2-5-flash-image", name: "gemini-2.5-flash-image", color: "oklch(0.58 0.2 25)" },
  { key: "seedance-2-0", name: "seedance-2.0-ref-to-video", color: "oklch(0.7 0.13 200)" },
  { key: "veo3-1-fast", name: "veo3.1-fast", color: "oklch(0.6 0.2 350)" },
  { key: "kling-o3", name: "kling-o3-image-to-video", color: "oklch(0.55 0.13 290)" },
  { key: "gpt-image-2", name: "gpt-image-2", color: "oklch(0.72 0.17 130)" },
  { key: "qwen-image-edit", name: "qwen-image-edit-plus", color: "oklch(0.62 0.14 230)" },
  { key: "doubao-seedream", name: "doubao-seedream-4.5", color: "oklch(0.6 0.12 160)" },
  { key: "gpt-5-4", name: "gpt-5.4", color: "oklch(0.5 0.16 300)" },
  { key: "claude-4-6", name: "claude-opus-4.6", color: "oklch(0.65 0.15 45)" },
]

// 生成 30 天每日消耗数据(积分),按模型拆分。确定性随机,避免 SSR/CSR 不一致。
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x7fffffff
  }
}

export interface DailyUsage {
  date: string
  total: number
  [model: string]: number | string
}

export const DAILY_USAGE: DailyUsage[] = (() => {
  const rand = seeded(20260524)
  const days: DailyUsage[] = []
  const start = new Date("2026-05-25T00:00:00")
  for (let i = 0; i < 30; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const date = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    // 波峰波谷,模拟创作高峰
    const wave = 0.35 + 0.65 * Math.abs(Math.sin(i / 3.1)) + (i > 9 && i < 18 ? 0.6 : 0)
    const row: DailyUsage = { date, total: 0 }
    let total = 0
    for (const m of MODELS) {
      const base = rand() * 900 * wave
      const v = Math.round(base * (m.key.includes("image") || m.key.includes("video") ? 1.6 : 0.5))
      row[m.key] = v
      total += v
    }
    row.total = total
    days.push(row)
  }
  return days
})()

// 按模型聚合(用于 By Model 视图)
export const USAGE_BY_MODEL = MODELS.map((m) => {
  const credits = DAILY_USAGE.reduce((sum, d) => sum + (d[m.key] as number), 0)
  return { ...m, credits }
}).sort((a, b) => b.credits - a.credits)

export const TOTAL_USED = USAGE_BY_MODEL.reduce((s, m) => s + m.credits, 0)

// 交易记录
export type TxnType = "recharge" | "consume" | "grant"
export interface Transaction {
  id: string
  type: TxnType
  title: string
  detail: string
  credits: number // 正=入账,负=消耗
  time: string
}

export const TRANSACTIONS: Transaction[] = [
  { id: "t1", type: "consume", title: "工作流执行 · 成片", detail: "三国 · 第一人称 / EP.07 配音+运镜", credits: -1840, time: "06-24 14:32" },
  { id: "t2", type: "recharge", title: "充值 · 微信支付", detail: "50,000 积分套餐(赠 2,000)", credits: 52000, time: "06-24 09:10" },
  { id: "t3", type: "consume", title: "Agent 对话 · 灵感发散", detail: "Google 工程师的一生 / 5 条灵感", credits: -320, time: "06-23 21:48" },
  { id: "t4", type: "consume", title: "工作流执行 · 出画面", detail: "深海未解之谜 / EP.04 6 个镜头", credits: -2260, time: "06-23 16:05" },
  { id: "t5", type: "grant", title: "月度赠送积分", detail: "专业版套餐每月赠送", credits: 60000, time: "06-01 00:00" },
  { id: "t6", type: "consume", title: "工作流执行 · 配音", detail: "大学毕业生玩转 AI / EP.09", credits: -540, time: "05-31 11:20" },
  { id: "t7", type: "recharge", title: "充值 · 支付宝", detail: "100,000 积分套餐(赠 8,000)", credits: 108000, time: "05-28 19:33" },
]

// 当前用户
export const CURRENT_USER = {
  name: "林深",
  handle: "@linshen",
  email: "linshen@inspira.app",
  avatar: "/avatar.png",
  plan: "专业版",
  wechatBound: false,
  joinedAt: "2026-03-12",
}
