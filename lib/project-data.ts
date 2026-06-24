// Project 内部各页面共用的演示数据(纯前端 mock)

import { PROJECTS } from "./app-data"

export function getProject(id: string) {
  return PROJECTS.find((p) => p.id === id) ?? PROJECTS[0]
}

/* ---------------- Agent 对话 ---------------- */

export type ChatRole = "user" | "agent"
export interface ChatMessage {
  id: string
  role: ChatRole
  content: string
  thinking?: string[]
  inspirations?: { ep: string; role: string; angle: string }[]
}

export const CHAT_HISTORY: ChatMessage[] = [
  {
    id: "m1",
    role: "user",
    content: "接着上一集「夷陵之败」,再往下讲几集。垂直叙事、短视频节奏,每集留个钩子。",
  },
  {
    id: "m2",
    role: "agent",
    content: "好的。我顺着这条线想了三集,串成「蜀汉之殇」小弧,集与集相互呼应:",
    thinking: [
      "回顾这条线:已讲过 曹操 / 孙权 / 周瑜,上集片尾留了「回到蜀汉」的钩子",
      "核对史实:确认「白帝城托孤」的人物关系与时间线",
      "找钩子:给这集设计一个指向关羽的悬念",
    ],
    inspirations: [
      { ep: "07", role: "刘备", angle: "白帝城托孤 · 枭雄临终的第一人称独白" },
      { ep: "08", role: "关羽", angle: "败走麦城 · 武圣的最后一夜" },
      { ep: "09", role: "张飞", angle: "阆中遇刺 · 以怒为刃的人,如何死于怒" },
    ],
  },
  {
    id: "m3",
    role: "user",
    content: "EP.07 很好,先把它送进工作流做成片吧。",
  },
  {
    id: "m4",
    role: "agent",
    content: "已把「EP.07 白帝城托孤」交给工作流。你可以在「工作流」标签里看每个节点的执行状态。",
  },
]

/* ---------------- Agent 配置 ---------------- */

export const AGENT_CONFIG = {
  model: "claude-opus-4.6",
  temperature: 0.8,
  topP: 0.9,
  maxTokens: 4096,
  systemPrompt:
    "你是「三国 · 第一人称」这条内容线的策划。始终以历史人物的第一视角叙事,语言克制、有悲怆感。每集必须与前作呼应,并在片尾留一个指向下一集的钩子。严格核对史实,不允许张冠李戴。",
}

export const MODEL_OPTIONS = [
  "claude-opus-4.6",
  "gpt-5.4",
  "gemini-3.1-pro-preview",
  "gemini-3.5-flash",
]

/* ---------------- 知识库 ---------------- */

export type DocStatus = "ready" | "processing" | "failed"
export type Scope = "shared" | "private"
export interface KbDoc {
  id: string
  name: string
  type: "PDF" | "Markdown" | "网页" | "TXT"
  size: string
  chunks: number
  status: DocStatus
  updatedAt: string
  scope: Scope
  owner: string // 成员 id
}

export const KB_DOCS: KbDoc[] = [
  { id: "d1", name: "三国志 · 蜀书(校注版).pdf", type: "PDF", size: "8.2 MB", chunks: 1240, status: "ready", updatedAt: "3 天前", scope: "shared", owner: "u1" },
  { id: "d2", name: "人物关系图谱.md", type: "Markdown", size: "64 KB", chunks: 86, status: "ready", updatedAt: "3 天前", scope: "shared", owner: "u1" },
  { id: "d3", name: "叙事口吻与文风范例.md", type: "Markdown", size: "32 KB", chunks: 41, status: "ready", updatedAt: "昨天", scope: "private", owner: "u2" },
  { id: "d4", name: "历史时间线 · 220-280.txt", type: "TXT", size: "18 KB", chunks: 28, status: "processing", updatedAt: "刚刚", scope: "shared", owner: "u1" },
  { id: "d5", name: "维基 · 夷陵之战", type: "网页", size: "—", chunks: 52, status: "ready", updatedAt: "1 周前", scope: "shared", owner: "u3" },
]

/* ---------------- MCP ---------------- */

export type McpStatus = "connected" | "disconnected" | "error"
export interface McpServer {
  id: string
  name: string
  desc: string
  status: McpStatus
  tools: string[]
  transport: "stdio" | "SSE" | "HTTP"
  scope: Scope
  owner: string
}

export const MCP_SERVERS: McpServer[] = [
  { id: "s1", name: "文生图 · Image Gen", desc: "把镜头描述生成画面", status: "connected", transport: "HTTP", tools: ["generate_image", "edit_image"], scope: "shared", owner: "u1" },
  { id: "s2", name: "语音合成 · TTS", desc: "为旁白合成配音", status: "connected", transport: "HTTP", tools: ["synthesize", "list_voices"], scope: "shared", owner: "u1" },
  { id: "s3", name: "联网检索 · Web Search", desc: "核对史实与时间线", status: "connected", transport: "SSE", tools: ["search", "fetch_page"], scope: "shared", owner: "u1" },
  { id: "s4", name: "合成引擎 · Render", desc: "运镜、字幕、剪辑合成", status: "error", transport: "stdio", tools: ["compose_timeline", "export_video"], scope: "shared", owner: "u3" },
  { id: "s5", name: "发布助手 · Publisher", desc: "一键发布到各平台", status: "disconnected", transport: "HTTP", tools: ["publish", "schedule"], scope: "private", owner: "u2" },
]

/* ---------------- 资产库 ---------------- */

export type AssetType = "video" | "image" | "audio" | "script"
export interface Asset {
  id: string
  type: AssetType
  title: string
  ep: string
  cover?: string
  meta: string
  createdAt: string
  owner: string
}

export const ASSETS: Asset[] = [
  { id: "a1", type: "video", title: "EP.07 白帝城托孤 · 成片", ep: "EP.07", cover: "/results/liubei.png", meta: "1080×1920 · 00:48", createdAt: "2 小时前", owner: "u1" },
  { id: "a2", type: "image", title: "白帝城寝殿 · 镜头 01", ep: "EP.07", cover: "/results/liubei.png", meta: "1080×1920 · PNG", createdAt: "2 小时前", owner: "u1" },
  { id: "a3", type: "image", title: "桃园结义闪回 · 镜头 02", ep: "EP.07", cover: "/results/taoyuan.png", meta: "1080×1920 · PNG", createdAt: "2 小时前", owner: "u1" },
  { id: "a4", type: "image", title: "空荡甲胄 · 镜头 07", ep: "EP.07", cover: "/results/guanyu.png", meta: "1080×1920 · PNG", createdAt: "2 小时前", owner: "u1" },
  { id: "a5", type: "audio", title: "EP.07 旁白配音", ep: "EP.07", meta: "迟暮男声 · 00:48", createdAt: "3 小时前", owner: "u2" },
  { id: "a6", type: "script", title: "EP.07 临终独白 · 文案", ep: "EP.07", meta: "3 段 · 480 字", createdAt: "4 小时前", owner: "u1" },
  { id: "a7", type: "video", title: "EP.06 夷陵之败 · 成片", ep: "EP.06", cover: "/results/yiling.png", meta: "1080×1920 · 00:52", createdAt: "3 天前", owner: "u3" },
  { id: "a8", type: "image", title: "火烧连营 · 镜头 04", ep: "EP.06", cover: "/results/yiling.png", meta: "1080×1920 · PNG", createdAt: "3 天前", owner: "u3" },
  { id: "a9", type: "image", title: "诸葛亮 · 远眺", ep: "EP.06", cover: "/results/zhugeliang.png", meta: "1080×1920 · PNG", createdAt: "3 天前", owner: "u2" },
  { id: "a10", type: "image", title: "张飞 · 帐中怒火", ep: "EP.09", cover: "/results/zhangfei.png", meta: "1080×1920 · PNG", createdAt: "5 天前", owner: "u1" },
]

/* ---------------- 团队成员 ---------------- */

export type MemberRole = "owner" | "admin" | "editor" | "viewer"
export interface Member {
  id: string
  name: string
  handle: string
  avatar?: string
  role: MemberRole
  joinedAt: string
  online: boolean
  // 该成员独享的 Agent 配置摘要
  agent: { model: string; temperature: number; episodes: number }
}

export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: "所有者",
  admin: "管理员",
  editor: "编辑",
  viewer: "只读",
}

export const MEMBERS: Member[] = [
  { id: "u1", name: "林墨", handle: "@linmo", avatar: "/avatar.png", role: "owner", joinedAt: "创建者", online: true, agent: { model: "claude-opus-4.6", temperature: 0.8, episodes: 7 } },
  { id: "u2", name: "陈星", handle: "@chenxing", role: "editor", joinedAt: "2 周前加入", online: true, agent: { model: "gpt-5.4", temperature: 1.0, episodes: 3 } },
  { id: "u3", name: "苏野", handle: "@suye", role: "editor", joinedAt: "1 周前加入", online: false, agent: { model: "gemini-3.1-pro-preview", temperature: 0.6, episodes: 2 } },
  { id: "u4", name: "周岚", handle: "@zhoulan", role: "viewer", joinedAt: "3 天前加入", online: false, agent: { model: "—", temperature: 0, episodes: 0 } },
]

export function getMember(id: string) {
  return MEMBERS.find((m) => m.id === id) ?? MEMBERS[0]
}
