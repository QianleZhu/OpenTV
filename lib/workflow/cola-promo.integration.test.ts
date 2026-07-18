// 可乐宣传片:以「内容库 + 工作流」方式生产(Claude 扮演 Agent 模块)。默认跳过。
//   建库+搭图(免费): RUN_COLA=build  npx vitest run lib/workflow/cola-promo.integration.test.ts
//   跑工作流(计费):   RUN_COLA=run   npx vitest run lib/workflow/cola-promo.integration.test.ts
// contentId/workflowId/结果 写入 COLA_OUT。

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

const OUT = process.env.COLA_OUT || resolve(process.cwd(), "cola-out.txt")
const PROJECT_ID = process.env.COLA_PROJECT_ID || "cmrg4j6e10001x2pytuatgigk"
const USER_ID = process.env.COLA_USER_ID || "n4rorOLtx0oi4SK57tk3FHOrh3BZvHjs"
const stage = process.env.RUN_COLA ?? ""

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

/* ---------- 内容库:自定义 schema(产品宣传片·分镜组版) ---------- */

// content_input 对「分镜组.k」切片后输出的字段(决定下游能注入哪些 {{input.X}})
const GROUP_SCHEMA = [
  { key: "场景", type: "string", description: "本组场景/环境" },
  { key: "运镜", type: "string", description: "整体运镜风格" },
  { key: "时长秒", type: "number", description: "本组时长(4-15)" },
  {
    key: "分镜",
    type: "array",
    description: "组内快剪分镜(一次调用内切镜)",
    items: {
      key: "分镜",
      type: "object",
      description: "一个分镜",
      fields: [
        { key: "起止秒", type: "string", description: "如 0-1.5秒" },
        { key: "画面描述", type: "string", description: "该分镜画面" },
      ],
    },
  },
  { key: "口播字幕", type: "string", description: "本组旁白/字幕文案" },
]

const CONTENT_SCHEMA = [
  { key: "产品名", type: "string", description: "产品名称" },
  { key: "一句话主张", type: "string", description: "核心主张" },
  { key: "画面基调", type: "string", description: "统一视觉风格/色调" },
  { key: "英雄图方向", type: "string", description: "产品英雄图生成方向(文档)" },
  {
    key: "分镜组",
    type: "array",
    description: "分镜组(每组=一次 Seedance 调用 4-15s)",
    items: { key: "组", type: "object", description: "一个分镜组", fields: GROUP_SCHEMA.concat([
      { key: "视频", type: "video", description: "生产回写" } as (typeof GROUP_SCHEMA)[number],
    ]) },
  },
]

const CONTENT_DATA = {
  产品名: "经典可乐",
  一句话主张: "年轻,就要够爽",
  画面基调: "黑金电影感 · 高对比 · 金色轮廓光 · premium · 鲜明活力",
  英雄图方向: "冰镇经典红罐,水珠,冰块,黑金布光,电影级产品广告特写",
  分镜组: [
    {
      场景: "黄昏城市街头篮球场,暖金逆光,水泥地反光",
      运镜: "跟拍 + 微升格,快切多机位",
      时长秒: 6,
      分镜: [
        { 起止秒: "0-1.5秒", 画面描述: "广角:年轻球员起跳扣篮,汗水在金色逆光中飞溅" },
        { 起止秒: "1.5-3.5秒", 画面描述: "篮筐下低角度仰拍:球穿网瞬间,升格慢镜" },
        { 起止秒: "3.5-6秒", 画面描述: "特写:球员落地仰头畅饮冰镇可乐,喉结滚动,水珠沿罐身滑落" },
      ],
      口播字幕: "热爱,从不停歇",
      视频: null,
    },
    {
      场景: "纯黑影棚,黑金布光,冰块与反光台面",
      运镜: "macro 侧移 + 极缓推近",
      时长秒: 5,
      分镜: [
        { 起止秒: "0-2.5秒", 画面描述: "极致产品特写:冰镇可乐罐,水珠滚落,金色轮廓光勾勒罐身,气泡上升" },
        { 起止秒: "2.5-5秒", 画面描述: "开罐瞬间:拉环开启,雾气升腾,气泡炸开,慢镜" },
      ],
      口播字幕: "冰爽,一触即发",
      视频: null,
    },
    {
      场景: "海边黄昏,一群年轻人,暖金逆光,尘埃光斑",
      运镜: "低角仰拍拉开 + 微升格,快切",
      时长秒: 7,
      分镜: [
        { 起止秒: "0-1.5秒", 画面描述: "低角仰拍:一群年轻人海边奔跑欢笑" },
        { 起止秒: "1.5-3秒", 画面描述: "中景:所有人同时举起冰镇可乐罐" },
        { 起止秒: "3-5秒", 画面描述: "脸部特写快切:大笑、逆光、碰罐" },
        { 起止秒: "5-7秒", 画面描述: "拉开大全景:众人跳跃定格欢呼,可乐高举,黄昏爆发暖光" },
      ],
      口播字幕: "此刻,属于我们",
      视频: null,
    },
  ],
}

/* ---------- 工作流图:共享英雄图 → 每个分镜组一条支线(参考图生视频) ---------- */

const HERO_SYSTEM = `你是顶级产品广告摄影师。产出一条英文生图提示词,生成「冰镇经典红色可乐罐」的英雄主图,
作为全片产品一致性的基准。要求:红色铝罐 + 金色顶盖,水珠凝结,深黑背景 + 金色轮廓光,冰块点缀,
反光台面,微距锐利,商业棚拍布光,premium 黑金电影感,高对比;16:9 横构图;画面无文字/logo/水印。
只输出提示词本身,不要解释。`

const VID_SYSTEM = `你是顶级产品广告导演,为「参考图生视频(Seedance)」写一条中文视频提示词。规则:
1) 参考图 @图片1 是产品「可乐」(冰镇红罐,黑金质感),画面里的可乐必须与 @图片1 完全一致;
2) 提示词第一行必须写:参考素材映射:可乐=@图片1。
3) 随后按「组内快剪时间线」逐段描述(如 0-1.5秒:…;1.5-3.5秒:…),体现多机位/快切的冲击感;
4) 融入黑金电影质感(高对比、金色轮廓光、premium)、按「运镜」字段运镜、产品自然露出;
5) 音效:保留真实同期特效音(开罐、气泡、冰块、脚步、欢呼、环境声);明确不要任何背景音乐/BGM/配乐/旋律;
只输出提示词本身,不要解释。`

const agent = (system: string, userPrompt: string) => ({
  prompt: system,
  userPrompt,
  jsonOutput: false,
  model: "gpt-5.1",
  maxTurns: 1,
  temperature: 1,
  tools: [] as string[],
})

const BGM_URL =
  process.env.COLA_BGM_URL ||
  "https://inspira.oss-cn-hangzhou.aliyuncs.com/projects/cola-promo/assets/music/3-strikes.m4a"

function buildColaGraph(contentId: string, groupCount: number) {
  const nodes: { id: string; type: string; config: Record<string, unknown> }[] = [
    { id: "hero_p", type: "agent", config: agent(HERO_SYSTEM, "请产出这款可乐的英雄主图提示词。") },
    { id: "hero_img", type: "generate_image", config: { model: "seedream-4.5", size: "16:9", quality: "2K", timeout: 300 } },
    { id: "hero_agg", type: "aggregate_image", config: {} },
  ]
  const edges: { id: string; source: string; sourcePort: string; target: string; targetPort: string }[] = [
    { id: "h_e1", source: "hero_p", sourcePort: "text", target: "hero_img", targetPort: "prompt" },
    { id: "h_e2", source: "hero_img", sourcePort: "image", target: "hero_agg", targetPort: "image1" },
  ]

  for (let k = 0; k < groupCount; k++) {
    const p = `g${k + 1}`
    nodes.push(
      { id: `${p}_src`, type: "content_input", config: { contentObjectId: contentId, selectorPath: `分镜组.${k}`, iterate: false, outputSchema: GROUP_SCHEMA } },
      { id: `${p}_vidp`, type: "agent", config: agent(VID_SYSTEM, "场景:{{input.场景}}\n运镜:{{input.运镜}}\n时长:{{input.时长秒}} 秒\n组内分镜(快剪时间线):{{input.分镜}}\n请产出这一组的 Seedance 视频提示词。") },
      { id: `${p}_dur`, type: "extract", config: { path: "时长秒" } },
      { id: `${p}_ttsx`, type: "extract", config: { path: "口播字幕" } },
      { id: `${p}_video`, type: "generate_video_reference", config: { model: "seedance-ref", resolution: "1080p", aspectRatio: "16:9", generateAudio: true, duration: 6, timeout: 600 } },
      { id: `${p}_pvv`, type: "preview_video", config: {} },
      { id: `${p}_tts`, type: "tts", config: { voice: "shaonv-female-1", speed: 1, timeout: 180 } },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_vidp`, targetPort: "input" },
      { id: `${p}_e2`, source: `${p}_src`, sourcePort: "output", target: `${p}_dur`, targetPort: "data" },
      { id: `${p}_e3`, source: `${p}_src`, sourcePort: "output", target: `${p}_ttsx`, targetPort: "data" },
      { id: `${p}_e4`, source: `${p}_vidp`, sourcePort: "text", target: `${p}_video`, targetPort: "prompt" },
      { id: `${p}_e5`, source: "hero_agg", sourcePort: "images", target: `${p}_video`, targetPort: "images" },
      { id: `${p}_e6`, source: `${p}_dur`, sourcePort: "text", target: `${p}_video`, targetPort: "duration" },
      { id: `${p}_e7`, source: `${p}_video`, sourcePort: "video", target: `${p}_pvv`, targetPort: "video" },
      { id: `${p}_e8`, source: `${p}_ttsx`, sourcePort: "text", target: `${p}_tts`, targetPort: "text" },
    )
  }

  // 收口:聚合各段视频/配音 → compose(拼接+黑金字幕+三层混音)→ 预览。整片都在工作流内。
  nodes.push(
    { id: "agg_v", type: "aggregate_video", config: {} },
    { id: "agg_a", type: "aggregate_audio", config: {} },
    // 字幕来源:整份分镜组数组(compose 逐段取「口播字幕」)
    { id: "caps_src", type: "content_input", config: { contentObjectId: contentId, selectorPath: "分镜组", iterate: false, outputSchema: GROUP_SCHEMA } },
    { id: "compose", type: "compose", config: { bgmUrl: BGM_URL, subtitleTemplate: "lowerThird", subtitlePosition: "bottom-left", accentColor: "#C9A24B", fps: 30, width: 1920, height: 1080 } },
    { id: "final_pv", type: "preview_video", config: {} },
  )
  for (let k = 0; k < groupCount; k++) {
    const p = `g${k + 1}`
    edges.push(
      { id: `aggv_${k}`, source: `${p}_video`, sourcePort: "video", target: "agg_v", targetPort: `video${k + 1}` },
      { id: `agga_${k}`, source: `${p}_tts`, sourcePort: "audio", target: "agg_a", targetPort: `audio${k + 1}` },
    )
  }
  edges.push(
    { id: "cmp_e1", source: "agg_v", sourcePort: "videos", target: "compose", targetPort: "videos" },
    { id: "cmp_e2", source: "agg_a", sourcePort: "audios", target: "compose", targetPort: "audios" },
    { id: "cmp_e3", source: "caps_src", sourcePort: "output", target: "compose", targetPort: "captions" },
    { id: "cmp_e4", source: "compose", sourcePort: "video", target: "final_pv", targetPort: "video" },
  )
  return { nodes, edges }
}

/* ---------- 阶段 ---------- */

describe.skipIf(stage !== "build")("可乐宣传片:建内容库 + 搭工作流(免费)", () => {
  it("创建内容对象 + 校验并落库工作流图", async () => {
    const { prisma } = await import("@/lib/db")
    const { createContentObject } = await import("@/lib/content/store")
    const { validateGraph, workflowGraphSchema, findDanglingRequiredInputs } = await import("@/lib/workflow/graph")
    const { buildInitialConfig } = await import("@/lib/workflow/node-catalog")
    const { findTemplateIssues } = await import("@/lib/workflow/template-vars")
    const { autoLayout } = await import("@/lib/workflow/auto-layout")

    // 1) 内容对象
    const content = await createContentObject(
      {
        projectId: PROJECT_ID,
        createdById: USER_ID,
        name: "经典可乐 · 年轻宣传片(分镜组)",
        kind: "product_promo",
        description: "黑金电影感 · 分镜组快剪 · 参考图一致性",
        schema: CONTENT_SCHEMA as never,
        data: CONTENT_DATA,
      },
      prisma as never,
    )
    record(`CONTENT_ID ${content.id}`)

    // 2) 搭图 + 复刻 processAgentGraph 校验链
    const raw = buildColaGraph(content.id, 3)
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

    // 3) 落库工作流定义
    const wf = await prisma.workflowDefinition.create({
      data: { projectId: PROJECT_ID, createdById: USER_ID, name: "经典可乐 · 分镜组工作流", status: "draft", graph: graph as never },
      select: { id: true, name: true },
    })
    record(`WORKFLOW_ID ${wf.id}`)
    record(`NODE_COUNT ${graph.nodes.length}`)
    expect(wf.id).toBeTruthy()
  }, 120_000)
})

describe.skipIf(stage !== "run")("可乐宣传片:运行工作流(计费)", () => {
  it("触发工作流 → 轮询到完成 → 汇报每步媒体产物", async () => {
    const { prisma } = await import("@/lib/db")
    const { triggerWorkflowRun } = await import("@/lib/workflow/trigger-run")

    const workflowId = process.env.COLA_WORKFLOW_ID || readOut("WORKFLOW_ID")
    expect(workflowId).toBeTruthy()

    const res = await triggerWorkflowRun({ projectId: PROJECT_ID, workflowId, createdById: USER_ID })
    expect(res.ok, JSON.stringify(res)).toBe(true)
    if (!res.ok) return
    const runId = res.runId
    record(`RUN_ID ${runId}`)

    // 轮询到终态(同进程后台跑,轮询保持进程存活)
    type RunRow = {
      status: string
      progress: number | null
      error: string | null
      steps: { nodeId: string; nodeType: string; status: string; output: unknown; error: string | null }[]
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const started = Date.now()
    let run: RunRow | null = null
    while (Date.now() - started < 20 * 60_000) {
      run = (await prisma.workflowRun.findUnique({
        where: { id: runId },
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
  }, 1_320_000)
})

// 用「上一次运行已生成的 3 段」直接测 compose 节点(不重生成 Seedance,零生成成本)
describe.skipIf(stage !== "compose-test")("compose 节点:拼接+字幕+三层混音(复用已有素材)", () => {
  it("compose.execute → 成片", async () => {
    const { composeNode } = await import("@/lib/workflow/nodes/compose")
    const RUN = process.env.COLA_RUN_ID || "cmrqoid0q0001icb89m236uos"
    const BASE = `https://inspira.oss-cn-hangzhou.aliyuncs.com/projects/${PROJECT_ID}/assets/runs/${RUN}`
    const videos = [
      { url: `${BASE}/g1_video/video-0de3165b.mp4`, durationSec: 6 },
      { url: `${BASE}/g2_video/video-8e3c7617.mp4`, durationSec: 5 },
      { url: `${BASE}/g3_video/video-2a81ba97.mp4`, durationSec: 7 },
    ]
    const audios = [
      { url: `${BASE}/g1_tts/audio-15c3266a.mp3` },
      { url: `${BASE}/g2_tts/audio-d7e2bbdf.mp3` },
      { url: `${BASE}/g3_tts/audio-c786360b.mp3` },
    ]
    const captions = [
      { 口播字幕: "热爱,从不停歇" },
      { 口播字幕: "冰爽,一触即发" },
      { 口播字幕: "此刻,属于我们" },
    ]
    const bgmUrl = `https://inspira.oss-cn-hangzhou.aliyuncs.com/projects/cola-promo/assets/music/3-strikes.m4a`

    const out = await composeNode.execute({
      inputs: { videos, audios, captions },
      config: { bgmUrl, subtitleTemplate: "lowerThird", subtitlePosition: "bottom-left", accentColor: "#C9A24B" },
      inputParams: {},
      ai: null,
      agentModel: null,
      projectId: PROJECT_ID,
      renderVideo: async (opts) => {
        const { renderPromoVideo } = await import("@/lib/video/render")
        return renderPromoVideo(opts)
      },
    })
    record(`COMPOSE ${JSON.stringify(out.video)}`)
    const url = (out.video as { url?: string })?.url
    expect(url).toMatch(/^https?:\/\//)
  }, 900_000)
})
