export type Project = {
  id: string
  name: string
  img: string
  genre: string
  // 这一条内容的「调性」标签——只是给人看的风格描述
  style: string[]
  summary: string
  episodes: number
  latest: string
  duration: string
}

// 这些都只是示例题材。题材完全由你决定,Agent 负责想,工作流负责做。
export const PROJECTS: Project[] = [
  {
    id: "sanguo",
    name: "三国 · 第一人称代入",
    img: "/results/liubei.png",
    genre: "历史 · 短剧叙事",
    style: ["第一人称", "集集承接", "历史正剧感"],
    summary: "以历史人物的第一人称讲述命运转折,一集集承接、留钩。",
    episodes: 12,
    latest: "EP.07 白帝城托孤",
    duration: "00:48",
  },
  {
    id: "google",
    name: "Google 工程师的一生",
    img: "/project-covers/google-engineer.png",
    genre: "科技 · 人物纪实",
    style: ["纪实旁白", "时间线", "冷静克制"],
    summary: "从校招到 Staff,一个工程师的二十年,讲技术也讲选择。",
    episodes: 8,
    latest: "EP.03 第一次 on-call",
    duration: "00:52",
  },
  {
    id: "aigrad",
    name: "大学毕业生玩转 AI",
    img: "/project-covers/ai-grad.png",
    genre: "教程 · 个人成长",
    style: ["口语化", "拆解步骤", "真实踩坑"],
    summary: "毕业生用 AI 接活、做副业,真实记录每一次踩坑和翻盘。",
    episodes: 15,
    latest: "EP.11 第一笔 AI 副业收入",
    duration: "00:44",
  },
  {
    id: "song",
    name: "宋朝美食日记",
    img: "/project-covers/song-food.png",
    genre: "美食 · 历史复刻",
    style: ["古风文案", "市井烟火", "下饭节奏"],
    summary: "复刻宋人一日三餐,把市井烟火气讲成一部下饭连续剧。",
    episodes: 9,
    latest: "EP.05 樊楼的那碗插肉面",
    duration: "00:50",
  },
  {
    id: "deepsea",
    name: "深海未解之谜",
    img: "/project-covers/deep-sea.png",
    genre: "科普 · 悬疑纪录",
    style: ["悬念解说", "层层揭谜", "停不下来"],
    summary: "每集一个深海谜团,用悬疑节奏把冷知识讲到让人停不下来。",
    episodes: 6,
    latest: "EP.04 马里亚纳的回声",
    duration: "00:47",
  },
  {
    id: "cyber",
    name: "赛博朋克通勤实录",
    img: "/project-covers/cyber-commute.png",
    genre: "科幻 · 世界观短片",
    style: ["冷峻独白", "世界观连贯", "风格统一"],
    summary: "一个普通打工人在赛博城市的日常,世界观连贯、风格统一。",
    episodes: 7,
    latest: "EP.06 雨夜的最后一班磁悬浮",
    duration: "00:55",
  },
]
