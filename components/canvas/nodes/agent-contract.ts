"use client"

// 节点 ↔ Agent 契约注册表(节点统一对外契约的 Agent 切面)。
// 每种节点类型声明三件事,接口驱动、按类型扩展:
//   buildContext — 怎么把该节点序列化成 Agent 可读的快照(每类字段不同)
//   updateSpec   — 该类型可更新字段的规范(随快照注入 system,Agent 据此传 fields)
//   applyUpdate  — 怎么把 Agent 传来的 fields 应用回节点(独立节点写 node.data,
//                  绑定/脚本节点写 Storyboard 记录)
// 新增节点类型 = 在 NODE_AGENT_CONTRACTS 注册一个契约;Agent 工具(update_node)保持通用。

import type { Edge, Node } from "@xyflow/react"
import type { ScriptAsset, Shot, StoryboardRecord } from "@/lib/script/types"
import { findNodePreset } from "@/lib/canvas/node-presets"
import { collectAssetRefs } from "@/lib/script/refs"
import { isTextSource } from "./text-source"
import { patchAssetData, patchShotPrompt } from "./storyboard-store"

/// 契约拿到的最小画布句柄(避免耦合整个 ReactFlow 实例)
export type AgentRf = {
  getNode: (id: string) => Node | undefined
  getEdges: () => Edge[]
  updateNodeData: (id: string, data: Record<string, unknown>) => void
}

export type NodeAgentArgs = { node: Node; rf: AgentRf; projectId: string }

export type NodeAgentContract = {
  /// 类型显示名(chip / 快照标头)
  label: string
  /// 序列化节点快照(每类不同:生图=提示词+参考+输出;脚本=资产+分镜清单…)
  buildContext: (args: NodeAgentArgs) => Promise<string> | string
  /// 可更新字段规范(注入 system;空串 = 只读类型)
  updateSpec: string
  /// 应用更新;返回已应用的字段名(抛错 = 更新失败,错误信息回传 Agent)
  applyUpdate: (args: NodeAgentArgs & { fields: Record<string, unknown> }) => Promise<string[]> | string[]
  /// 节点的视觉产出(可选):视觉模型对话时,图片直接附、视频抽关键帧附
  getOutput?: (args: NodeAgentArgs) => Promise<{ kind: "image" | "video"; url: string } | null>
  /// 节点的**输入参考图**(可选)。看不到参考图的话,「为什么生成的和参考图不像」
  /// 这种问题 Agent 只能瞎猜 —— 它手上只有提示词里的 @图片N 锚点,没见过图本身
  getInputs?: (args: NodeAgentArgs) => Promise<{ url: string; label: string }[]>
}

/* ───────────────── 公共小工具 ───────────────── */

type MediaData = {
  title?: string
  url?: string
  filename?: string
  prompt?: string
  content?: string
  scriptNodeId?: string
  assetId?: string
  shotId?: string
  model?: string
  aspectRatio?: string
  resolution?: string
  quality?: string
  duration?: number
  audio?: boolean
  uploaded?: boolean
  presetKey?: string
  presetParams?: Record<string, string>
}

const stripHtml = (html: string) =>
  String(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/// 纯文本(空行分段)→ 文本节点的 HTML 正文
const textToHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("")

async function fetchRecord(projectId: string, scriptNodeId: string): Promise<StoryboardRecord | null> {
  try {
    const res = await fetch(`/api/projects/${projectId}/storyboard?nodeId=${scriptNodeId}`, { cache: "no-store" })
    return res.ok ? ((await res.json()) as StoryboardRecord | null) : null
  } catch {
    return null
  }
}

/// 直接落库某分镜/资产(脚本节点自身没有 store 订阅时用;PATCH 与工作台同一端点)
async function patchStoryboardDirect(
  projectId: string,
  scriptNodeId: string,
  body: { shotId?: string; shot?: Partial<Shot>; assetId?: string; asset?: Partial<ScriptAsset> },
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/storyboard`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: scriptNodeId, ...body }),
  })
  if (!res.ok) throw new Error("写回分镜记录失败")
}

/// 连线输入的通用序列化(文本给摘录,媒体给名称)
function inputsOf(node: Node, rf: AgentRf): string[] {
  return rf
    .getEdges()
    .filter((e) => e.target === node.id)
    .map((e) => rf.getNode(e.source))
    .filter((n): n is Node => !!n)
    .map((n) => {
      const dd = (n.data ?? {}) as MediaData
      if (isTextSource(n.type)) {
        const t = stripHtml(dd.content ?? "")
        const label = n.type === "videoScript" ? "视频拆解" : "文本"
        return `- ${label}:「${t.slice(0, 120)}${t.length > 120 ? "…" : ""}」`
      }
      const label = NODE_AGENT_CONTRACTS[n.type ?? ""]?.label ?? n.type
      return `- ${label}:${dd.title || dd.filename || "未命名"}${dd.url ? "(有内容)" : ""}`
    })
}

/// 第一个可引用的输入名,用来在规则里举个具体例子(比写「资产名」占位更管用)
function firstRefName(node: Node, rf: AgentRf): string | null {
  for (const e of rf.getEdges()) {
    if (e.target !== node.id) continue
    const n = rf.getNode(e.source)
    if (!n || isTextSource(n.type)) continue
    const dd = (n.data ?? {}) as MediaData
    const name = dd.title || dd.filename
    if (name) return name
  }
  return null
}

const pickEnum = (v: unknown, allowed: string[]) =>
  typeof v === "string" && allowed.includes(v) ? v : undefined

/* ───────────────── 图片 / 视频(独立 + 绑定资产/分镜) ───────────────── */

async function mediaContext(kind: "image" | "video", { node, rf, projectId }: NodeAgentArgs): Promise<string> {
  const d = (node.data ?? {}) as MediaData
  const contract = kind === "image" ? imageContract : videoContract
  const lines = [`节点:${d.title || contract.label}(nodeId: ${node.id},类型: ${contract.label})`]

  let prompt = d.prompt ?? ""
  let output = d.url ?? ""
  if (d.scriptNodeId && (d.assetId || d.shotId)) {
    const rec = await fetchRecord(projectId, d.scriptNodeId)
    if (rec && d.assetId) {
      const a = rec.assets.find((x) => x.id === d.assetId)
      if (a) {
        lines.push(`绑定:资产设定图「${a.name}」(${a.kind};描述:${(a.description ?? "").slice(0, 120)})`)
        prompt = a.imagePrompt ?? ""
        output = a.imageUrl ?? ""
      }
    } else if (rec && d.shotId) {
      const s = rec.shots.find((x) => x.id === d.shotId)
      if (s) {
        lines.push(
          `绑定:分镜 #${s.id}(${kind === "image" ? "分镜图" : "分镜视频"};时长 ${s.duration ?? "?"}s;画面:${(s.scene ?? "").slice(0, 120)})`,
        )
        prompt = (kind === "image" ? s.imagePrompt : s.videoPrompt) ?? ""
        output = (kind === "image" ? s.frameUrl : s.videoUrl) ?? ""
        // 绑定节点的资产图节点 data 里没有 title/url,靠连线(inputsOf)看不到引用名 ——
        // 必须从记录里点出来,否则 Agent 不知道 @资产名 的存在,改写提示词时会把引用全丢掉
        const referencable = rec.assets.filter((a) => a.imageUrl && a.name)
        if (referencable.length) {
          lines.push(
            `可引用的资产设定图(**参考图完全由提示词里的 @资产名 决定**,画布上的连线只是可视化):` +
              referencable.map((a) => `@${a.name}`).join("、"),
            `改写提示词必须保留这些 @引用,且**每次提到该素材都要带 @名字**(只在开头声明一次不算)。` +
              `引用全丢的话参考图一张都不会下发,人物/场景会跑形。也不要自己写 @imageN / @图片N —— ` +
              `那是系统按模型语法从 @资产名 转出来的产物,手写会让引用全部失效。`,
          )
        }
      }
    }
  }
  // 内置预设节点的提示词不在 data.prompt 里(生成时按参数现场合成),不点出来 Agent 会
  // 以为这节点是空的,进而去「补」一份提示词——那会和预设打架。
  const preset = kind === "image" ? findNodePreset(d.presetKey) : undefined
  if (preset) {
    const paramText = preset.params
      .map((p) => `${p.label}=${d.presetParams?.[p.key] ?? p.default}`)
      .join(" · ")
    lines.push(
      `内置预设:${preset.label}(${preset.description})${paramText ? `;参数:${paramText}` : ""}`,
      preset.action === "framesGrid"
        ? `产出是抽帧宫格图(本地 ffmpeg + sharp,不调模型),没有提示词。`
        : `提示词由该预设现场合成,不在节点字段里;data.prompt 只是额外补充。`,
    )
  }
  if (prompt) lines.push(`${preset ? "额外补充提示词" : "当前提示词"}:\n${prompt.slice(0, 2500)}`)

  const params: string[] = []
  if (d.model) params.push(`模型 ${d.model}`)
  if (d.aspectRatio) params.push(`画幅 ${d.aspectRatio}`)
  if (kind === "image" && d.resolution) params.push(`画质 ${d.resolution}`)
  if (kind === "video") {
    if (d.quality) params.push(`分辨率 ${d.quality}`)
    if (d.duration) params.push(`时长 ${d.duration}s`)
    params.push(`音频 ${(d.audio ?? true) ? "开" : "关"}`)
  }
  if (params.length) lines.push(`参数:${params.join(" · ")}`)

  const inputs = inputsOf(node, rf)
  if (inputs.length) {
    // 规则写在名字**旁边**,不是塞在别处:Agent 每轮都读这段快照,
    // 而「写 @真名、别自己写 @imageN」这条一旦漏掉,引用会静默失效(见下)
    lines.push(
      `接收的输入(连线,下面这些名字就是可用的引用名):\n${inputs.join("\n")}`,
      `引用规则:写成「好读的称呼 + 紧跟 @真名」,如「绛线 @${firstRefName(node, rf) ?? "资产名"} 后脚压低」——` +
        `只写长名满篇读不下去,只写称呼又不算引用。` +
        `**绝对不要自己写 @image1 / @imageN** —— 系统会按所选模型把 @名字 自动转成对应语法` +
        `(Seedance=@imageN、Kling=<<<image_N>>>、MiniMax=正文里的 Image N);` +
        `你手写 @imageN 会让系统找不到任何引用,参考图根本不会被下发。` +
        `而且**每次提到这个素材都要带 @名字**,不能只在开头声明一次 —— 后面段落里裸写名字不算引用。`,
    )
  }
  lines.push(output ? `已有输出:${output}` : "尚未生成输出")
  return lines.join("\n")
}

/// 节点的视觉产出 URL(独立节点 = data.url;绑定 = Storyboard 记录里的产出)
async function mediaOutput(
  kind: "image" | "video",
  { node, projectId }: NodeAgentArgs,
): Promise<{ kind: "image" | "video"; url: string } | null> {
  const d = (node.data ?? {}) as MediaData
  let url = d.url
  if (d.scriptNodeId && (d.assetId || d.shotId)) {
    const rec = await fetchRecord(projectId, d.scriptNodeId)
    if (rec && d.assetId) url = rec.assets.find((x) => x.id === d.assetId)?.imageUrl ?? url
    else if (rec && d.shotId) {
      const s = rec.shots.find((x) => x.id === d.shotId)
      url = (kind === "image" ? s?.frameUrl : s?.videoUrl) ?? url
    }
  }
  return url ? { kind, url } : null
}

/// 节点的输入参考图 = 固化的源图(seedUrl,画面推演/图生图用)+ 连线进来的图片节点。
/// 和 media-node.tsx 里生成时组装 imageUrls 的口径一致(顺序也一致),
/// 否则 Agent 数的「@image2」和实际下发的第 2 张不是同一张
function mediaInputs({ node, rf }: NodeAgentArgs): { url: string; label: string }[] {
  const d = (node.data ?? {}) as MediaData & { seedUrl?: string; seedName?: string }
  const seed = d.seedUrl ? [{ url: d.seedUrl, label: d.seedName ?? "源图" }] : []
  const incoming = rf
    .getEdges()
    .filter((e) => e.target === node.id)
    .map((e) => rf.getNode(e.source))
    .filter((n) => n?.type === "image")
    .map((n) => {
      const dd = (n?.data ?? {}) as MediaData
      return dd.url ? { url: dd.url, label: dd.title || dd.filename || "参考图" } : null
    })
    .filter((x): x is { url: string; label: string } => !!x)
  const seen = new Set<string>()
  return [...seed, ...incoming].filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
}

/// prompt 写回:独立节点 → node.data;绑定 → Storyboard(store 有缓存走 store,兜底直连 API)
async function applyMediaPrompt(kind: "image" | "video", args: NodeAgentArgs, prompt: string): Promise<void> {
  const d = (args.node.data ?? {}) as MediaData
  if (d.scriptNodeId && d.assetId) {
    patchAssetData(d.scriptNodeId, d.assetId, { imagePrompt: prompt })
  } else if (d.scriptNodeId && d.shotId) {
    // 闸门:改写不能把 @资产名 引用全抹掉。绑定分镜的参考图完全由提示词里的 @ 决定,
    // 全丢 = 参考图静默不下发、人物跑形(Agent 真踩过:重写后只剩裸描述)。
    // 抛错会以 {ok:false, error} 回给 Agent,它会带着可用名单重写。
    const rec = await fetchRecord(args.projectId, d.scriptNodeId)
    if (rec) {
      const s = rec.shots.find((x) => x.id === d.shotId)
      const oldPrompt = (kind === "image" ? s?.imagePrompt : s?.videoPrompt) ?? ""
      const oldRefs = collectAssetRefs(oldPrompt, rec.assets)
      if (oldRefs.length > 0 && collectAssetRefs(prompt, rec.assets).length === 0) {
        throw new Error(
          `拒绝写入:新提示词把 @资产名 引用全丢了(原有 ${oldRefs.map((r) => `@${r.asset.name}`).join("、")})。` +
            `参考图完全由提示词里的 @资产名 决定,全部去掉后参考图不会下发、人物/场景会跑形。` +
            `请保留引用重写:每次提到该素材都写「好读的称呼 + @真名」,不要自己写 @imageN。`,
        )
      }
    }
    patchShotPrompt(d.scriptNodeId, d.shotId, kind === "image" ? { imagePrompt: prompt } : { videoPrompt: prompt })
  } else {
    args.rf.updateNodeData(args.node.id, { prompt })
  }
}

const imageContract: NodeAgentContract = {
  label: "AI 生图",
  buildContext: (args) => mediaContext("image", args),
  getOutput: (args) => mediaOutput("image", args),
  getInputs: async (args) => mediaInputs(args),
  updateSpec: `- prompt?: string —— 生图提示词全文(整体替换;绑定资产/分镜图时写回对应记录。
  绑定分镜图的参考图完全由提示词里的 @资产名 决定 —— 改写必须保留这些引用,全丢会被拒绝写入)
- title?: string —— 节点标题
- aspectRatio?: "16:9" | "9:16" | "1:1" —— 画幅
- resolution?: "1K" | "2K" | "4K" —— 画质`,
  applyUpdate: async (args) => {
    const { fields, rf, node } = args
    const applied: string[] = []
    if (typeof fields.prompt === "string") {
      await applyMediaPrompt("image", args, fields.prompt)
      applied.push("prompt")
    }
    if (typeof fields.title === "string") {
      rf.updateNodeData(node.id, { title: fields.title.slice(0, 60) })
      applied.push("title")
    }
    const aspect = pickEnum(fields.aspectRatio, ["16:9", "9:16", "1:1"])
    if (aspect) {
      rf.updateNodeData(node.id, { aspectRatio: aspect })
      applied.push("aspectRatio")
    }
    const resolution = pickEnum(fields.resolution, ["1K", "2K", "4K"])
    if (resolution) {
      rf.updateNodeData(node.id, { resolution })
      applied.push("resolution")
    }
    return applied
  },
}

const videoContract: NodeAgentContract = {
  label: "AI 生视频",
  buildContext: (args) => mediaContext("video", args),
  getOutput: (args) => mediaOutput("video", args),
  getInputs: async (args) => mediaInputs(args),
  updateSpec: `- prompt?: string —— 视频运动提示词全文(整体替换;绑定分镜时写回分镜记录。
  绑定分镜的参考图完全由提示词里的 @资产名 决定 —— 改写必须保留这些引用,全丢会被拒绝写入)
- title?: string —— 节点标题
- duration?: number —— 时长(4–15 秒整数)
- aspectRatio?: "16:9" | "9:16" | "1:1" —— 画幅
- quality?: "480p" | "720p" | "1080p" —— 分辨率
- audio?: boolean —— 是否生成音频`,
  applyUpdate: async (args) => {
    const { fields, rf, node } = args
    const d = (node.data ?? {}) as MediaData
    const applied: string[] = []
    if (typeof fields.prompt === "string") {
      await applyMediaPrompt("video", args, fields.prompt)
      applied.push("prompt")
    }
    if (typeof fields.title === "string") {
      rf.updateNodeData(node.id, { title: fields.title.slice(0, 60) })
      applied.push("title")
    }
    if (typeof fields.duration === "number") {
      const duration = Math.min(15, Math.max(4, Math.round(fields.duration)))
      if (d.scriptNodeId && d.shotId) patchShotPrompt(d.scriptNodeId, d.shotId, { duration })
      else rf.updateNodeData(node.id, { duration })
      applied.push("duration")
    }
    const aspect = pickEnum(fields.aspectRatio, ["16:9", "9:16", "1:1"])
    if (aspect) {
      rf.updateNodeData(node.id, { aspectRatio: aspect })
      applied.push("aspectRatio")
    }
    const quality = pickEnum(fields.quality, ["480p", "720p", "1080p"])
    if (quality) {
      rf.updateNodeData(node.id, { quality })
      applied.push("quality")
    }
    if (typeof fields.audio === "boolean") {
      rf.updateNodeData(node.id, { audio: fields.audio })
      applied.push("audio")
    }
    return applied
  },
}

/* ───────────────── 文本 ───────────────── */

const textContract: NodeAgentContract = {
  label: "文本",
  buildContext: ({ node }) => {
    const d = (node.data ?? {}) as MediaData
    const content = stripHtml(d.content ?? "")
    return [
      `节点:${d.title || "文本"}(nodeId: ${node.id},类型: 文本)`,
      content ? `正文:\n${content.slice(0, 2000)}` : "正文为空",
    ].join("\n")
  },
  updateSpec: `- content?: string —— 正文(纯文本,空行分段;整体替换)
- title?: string —— 节点标题`,
  applyUpdate: ({ fields, rf, node }) => {
    const applied: string[] = []
    if (typeof fields.content === "string") {
      rf.updateNodeData(node.id, { content: textToHtml(fields.content) })
      applied.push("content")
    }
    if (typeof fields.title === "string") {
      rf.updateNodeData(node.id, { title: fields.title.slice(0, 60) })
      applied.push("title")
    }
    return applied
  },
}

/* ───────────────── 视频拆解(视频进、文本出) ───────────────── */

const videoScriptContract: NodeAgentContract = {
  label: "视频拆解",
  buildContext: ({ node, rf }) => {
    const d = (node.data ?? {}) as MediaData & { sourceName?: string; depth?: string; focus?: string }
    const content = (d.content ?? "").trim()
    const inputs = inputsOf(node, rf)
    return [
      `节点:${d.title || "视频拆解"}(nodeId: ${node.id},类型: 视频拆解)`,
      `参数:深度 ${d.depth === "quick" ? "结构速览" : "完整拆解"} · 侧重 ${d.focus === "outfit" ? "穿搭" : "通用"}`,
      inputs.length ? `源视频(连线):\n${inputs.join("\n")}` : "尚未接入源视频",
      // 拆解结果是 Markdown(含表格),原样给 Agent——它要能引用里面的时间戳和镜号
      content ? `拆解结果:\n${content.slice(0, 4000)}` : "尚未拆解",
    ].join("\n")
  },
  // 正文是模型看视频拆出来的证据,不该让 Agent 凭空重写;要改就重跑拆解
  updateSpec: `- title?: string —— 节点标题
(拆解正文由模型读视频产出,不支持直接改写;要变结果请让用户调参数后重新拆解)`,
  applyUpdate: ({ fields, rf, node }) => {
    if (typeof fields.title !== "string") return []
    rf.updateNodeData(node.id, { title: fields.title.slice(0, 60) })
    return ["title"]
  },
}

/* ───────────────── 脚本生成器 ───────────────── */

const scriptContract: NodeAgentContract = {
  label: "脚本生成器",
  buildContext: async ({ node, projectId }) => {
    const rec = await fetchRecord(projectId, node.id)
    if (!rec) return `节点:脚本生成器(nodeId: ${node.id})——还没有生成记录`
    const lines = [
      `节点:脚本生成器(nodeId: ${node.id},状态: ${rec.status},阶段: ${rec.stage})`,
      rec.story ? `剧本梗概:\n${rec.story.slice(0, 800)}${rec.story.length > 800 ? "…" : ""}` : "",
      `资产 ${rec.assets.length} 个(${rec.assets.filter((a) => a.imageUrl).length} 有设定图):`,
      ...rec.assets.map(
        (a) =>
          `- [${a.id}] ${a.kind === "character" ? "角色" : a.kind === "scene" ? "场景" : "道具"}·${a.name}${a.imageUrl ? "(有图)" : ""}${a.description ? `:${a.description.slice(0, 60)}` : ""}`,
      ),
      `分镜 ${rec.shots.length} 个(${rec.shots.filter((s) => s.videoPrompt).length} 已合成提示词):`,
      ...rec.shots
        .slice(0, 30)
        .map(
          (s) =>
            `- [${s.id}] ${s.duration ?? "?"}s·${s.shotSize ?? "?"}·${s.videoPrompt ? "已合成" : "未合成"}·${(s.scene ?? "").slice(0, 60)}`,
        ),
      rec.shots.length > 30 ? `…(共 ${rec.shots.length} 镜,余略)` : "",
    ]
    return lines.filter(Boolean).join("\n")
  },
  updateSpec: `按需传其一(一次改一个对象,多处修改分多次调用):
- shot?: { id: string(镜号,必填), scene?, duration?(4-15), shotSize?, mood?, dialogue?, sfx?, camera?, imagePrompt?(分镜图提示词), videoPrompt?(视频运动提示词) }
- asset?: { id: string(资产 id,必填,见快照方括号), name?, description?, imagePrompt?(设定图生图提示词) }`,
  applyUpdate: async ({ fields, node, projectId }) => {
    const applied: string[] = []
    const shot = fields.shot as (Partial<Shot> & { id?: string }) | undefined
    const asset = fields.asset as (Partial<ScriptAsset> & { id?: string }) | undefined
    if (shot?.id) {
      const { id, ...patch } = shot
      if (typeof patch.duration === "number") patch.duration = Math.min(15, Math.max(4, Math.round(patch.duration)))
      await patchStoryboardDirect(projectId, node.id, { shotId: id, shot: patch })
      applied.push(`shot#${id}(${Object.keys(patch).join(",")})`)
    }
    if (asset?.id) {
      const { id, ...patch } = asset
      await patchStoryboardDirect(projectId, node.id, { assetId: id, asset: patch })
      applied.push(`asset#${id}(${Object.keys(patch).join(",")})`)
    }
    if (applied.length === 0) throw new Error("fields 里没有可应用的 shot/asset(需带 id)")
    return applied
  },
}

/* ───────────────── 组壳(只读) ───────────────── */

const shellContract = (label: string): NodeAgentContract => ({
  label,
  buildContext: async ({ node, projectId }) => {
    const d = (node.data ?? {}) as { scriptNodeId?: string; kind?: string; title?: string }
    const rec = d.scriptNodeId ? await fetchRecord(projectId, d.scriptNodeId) : null
    const done = !rec
      ? "?"
      : d.kind === "frames"
        ? `${rec.shots.filter((s) => s.frameUrl).length}/${rec.shots.length}`
        : d.kind === "videos"
          ? `${rec.shots.filter((s) => s.videoUrl).length}/${rec.shots.length}`
          : `${rec.assets.filter((a) => a.imageUrl).length}/${rec.assets.length}`
    return `节点:${d.title || label}(nodeId: ${node.id},类型: ${label},只读容器)——已生成 ${done}。要改具体内容请引用组内的单个节点或脚本生成器。`
  },
  updateSpec: "",
  applyUpdate: () => {
    throw new Error("组壳是只读容器,不支持更新;请引用组内单个节点")
  },
})

/* ───────────────── 注册表 ───────────────── */

export const NODE_AGENT_CONTRACTS: Record<string, NodeAgentContract> = {
  text: textContract,
  script: scriptContract,
  image: imageContract,
  video: videoContract,
  videoScript: videoScriptContract,
  audio: {
    label: "音频",
    buildContext: ({ node }) => {
      const d = (node.data ?? {}) as MediaData
      return `节点:${d.title || d.filename || "音频"}(nodeId: ${node.id},类型: 音频)${d.url ? "——已有内容" : "——为空"}`
    },
    updateSpec: `- title?: string —— 节点标题`,
    applyUpdate: ({ fields, rf, node }) => {
      if (typeof fields.title !== "string") return []
      rf.updateNodeData(node.id, { title: fields.title.slice(0, 60) })
      return ["title"]
    },
  },
  shotGroup: shellContract("分镜组"),
  assetGroup: shellContract("资产组"),
  // 旧类型别名(历史画布)
  assetImage: imageContract,
  shotFrame: imageContract,
  shotVideo: videoContract,
}

export function contractFor(node: Node | undefined): NodeAgentContract | undefined {
  return node ? NODE_AGENT_CONTRACTS[node.type ?? ""] : undefined
}
