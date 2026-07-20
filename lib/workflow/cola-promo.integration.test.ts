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
  { key: "衔接", type: "string", description: "如何承接上一组的色调/能量/运动方向(首组留空)" },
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
  画面基调:
    "黑金电影质感 · 高对比 · 金色轮廓光 · 胶片颗粒 · 浅景深 · 暖金与冷蓝对撞 · premium 商业广告级 · 鲜明活力",
  英雄图方向: "冰镇经典红罐,水珠凝结,金色顶盖,深黑背景金色轮廓光,冰块点缀,微距锐利",
  // 5 组 × 12s = 60s;一条连续弧线:破晓唤醒 → 街头热浪 → 霓虹夜 → 黄昏相聚 → 海边高潮+产品收尾。
  // 每组「衔接」显式承接上一组结尾的色调/能量/运动。
  分镜组: [
    {
      场景: "城市黎明,高楼天台与玻璃幕墙,第一缕金色晨光穿薄雾",
      运镜: "由静到动:大远景极缓推进 → 产品微距 → 人物中近景",
      衔接: "",
      时长秒: 12,
      分镜: [
        { 起止秒: "0-3秒", 画面描述: "大远景:城市天际线黎明微光,金色阳光刺破薄雾,镜头极缓推进,冷蓝天空边缘渐暖,胶片颗粒" },
        { 起止秒: "3-7秒", 画面描述: "微距特写:冰镇可乐罐立于天台栏杆,水珠沿罐身滚落,金色轮廓光勾勒,背景城市虚化成金色光斑" },
        { 起止秒: "7-12秒", 画面描述: "中近景:年轻人逆光拉环开罐,雾气升腾,仰头畅饮,喉结滚动,晨光在脸颊描金边,风吹发丝" },
      ],
      口播字幕: "新的一天,从这一口开始",
      视频: null,
    },
    {
      场景: "正午城市街头篮球场与滑板巷道,烈日暖调,水泥地反光",
      运镜: "跟拍 + 升格 + 甩镜快切,多机位,动感强烈",
      衔接: "接上一组畅饮后的畅快能量,镜头从饮者脸部向右甩镜,顺势切入烈日街头;色调由清晨柔金转为正午高对比暖色,能量陡然升级",
      时长秒: 12,
      分镜: [
        { 起止秒: "0-3秒", 画面描述: "甩镜入场,广角跟拍年轻人街头运球突破,汗水在阳光下飞溅,升格" },
        { 起止秒: "3-6秒", 画面描述: "篮筐下低角度仰拍,扣篮球穿网瞬间,升格慢镜,逆光尘埃" },
        { 起止秒: "6-9秒", 画面描述: "硬切,滑板少年贴地滑行,贴地跟拍,手握冰镇可乐,巷道涂鸦飞速掠过" },
        { 起止秒: "9-12秒", 画面描述: "特写,少年腾空抓板同时仰头灌一口可乐,水珠飞溅,定格微升格" },
      ],
      口播字幕: "热爱,从不停歇",
      视频: null,
    },
    {
      场景: "入夜城市,livehouse 与天桥霓虹,湿漉街道倒影,赛博紫红蓝",
      运镜: "手持穿越人群 + 甩镜 + 追焦光轨,快切",
      衔接: "接上一组腾空定格,由白日烈日直接昼夜转场切入夜色霓虹;暖调转为霓虹紫红蓝,能量从运动转为躁动的夜",
      时长秒: 12,
      分镜: [
        { 起止秒: "0-4秒", 画面描述: "手持穿越 livehouse 人群,霓虹频闪,人群跃动剪影,可乐在灯光下举起成剪影" },
        { 起止秒: "4-7秒", 画面描述: "脸部特写随鼓点晃动,霓虹在皮肤上流动,汗光,浅景深" },
        { 起止秒: "7-12秒", 画面描述: "切夜骑,追焦拍摄,城市霓虹拉出光轨拖尾,手握可乐,湿地倒影,速度感" },
      ],
      口播字幕: "夜色再长,活力不减",
      视频: null,
    },
    {
      场景: "黄昏屋顶聚会,暖阳金光,朋友围坐,烧烤野餐,海风",
      运镜: "横移长镜扫过一排笑脸 + 手持自然微动,温暖轻快",
      衔接: "接上一组夜骑光轨,光轨收束、色调由冷霓虹转回黄昏暖金;从个体的躁动转为群体的温暖欢聚,节奏放缓",
      时长秒: 12,
      分镜: [
        { 起止秒: "0-4秒", 画面描述: "横移长镜扫过屋顶一排年轻人笑脸,黄昏逆光,金色尘埃,人人手握可乐" },
        { 起止秒: "4-8秒", 画面描述: "特写两人碰罐,冰镇可乐相碰水珠飞溅,慢镜,笑声" },
        { 起止秒: "8-12秒", 画面描述: "拉开中景,众人举罐欢笑,海风吹动衣角,暖阳漫射" },
      ],
      口播字幕: "快乐,要一起分享",
      视频: null,
    },
    {
      场景: "海边黄昏情绪最高潮 → 产品英雄收尾,暖金爆发光与尘埃光斑",
      运镜: "低角仰拍拉开 + 升格定格 → 缓推产品英雄镜头",
      衔接: "接上一组群体欢笑,情绪推向最高点,镜头拉开成大全景,黄昏暖光爆发;最后收束到产品英雄镜头",
      时长秒: 12,
      分镜: [
        { 起止秒: "0-4秒", 画面描述: "低角仰拍,一群年轻人海边同时举罐跳跃,逆光剪影,黄昏暖光爆发,尘埃光斑" },
        { 起止秒: "4-7秒", 画面描述: "空中定格微升格,所有人腾空、可乐高举,欢呼" },
        { 起止秒: "7-12秒", 画面描述: "缓切产品英雄镜头,冰镇可乐罐立于黑金背景,水珠与金色轮廓光,缓推定格(留白供叠 logo/slogan)" },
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

const VID_SYSTEM = `你是顶级产品广告导演 + 摄影指导,为「参考图生视频(Seedance)」写一条【详细】的中文视频提示词。硬性要求:

【一致性】参考图 @图片1 是产品「可乐」(冰镇红罐,黑金质感,水珠凝结)。画面里的可乐必须与 @图片1 完全一致——同样造型/配色/材质/顶盖,只换场景与角度,绝不重新设计产品。

【格式】提示词第一行必须写:参考素材映射:可乐=@图片1。
随后严格按「组内快剪时间线」逐个时间段展开(如 0-3秒:… / 3-7秒:… / 7-12秒:…)。每一段都要写足以下维度,缺一不可:
· 景别与镜头(大远景/全景/中景/特写/微距;广角/长焦)
· 相机运动(推/拉/摇/移/跟/环绕/甩镜/升格降格,并写清方向与速度节奏)
· 主体动作(人物或产品的具体动作、情绪、细节,如水珠滚落/汗水飞溅/拉环开启)
· 光影(具体光位:逆光/侧光/顶光;色温:暖金/冷蓝;对比、高光、金色轮廓光;粒子/尘埃/雾气/耀斑)
· 色调与质感(黑金电影调、胶片颗粒、浅景深虚化)
· 产品露出(可乐如何自然出现在这一段画面里)
· 段间转场(硬切/甩镜/匹配剪辑,让快剪有冲击力)

【承接】若给了「衔接」,第一个镜头的运镜方向、色调、能量必须顺承上一组结尾,让整片流畅不断裂;并在结尾留出可衔接下一组的动势/情绪走向。

【音效】结尾用一句写清同期特效音:按画面保留真实特效音(开罐"噗"、气泡、冰块碰撞、脚步、欢呼、风声、环境声等);明确不要任何背景音乐/BGM/配乐/旋律。

【篇幅与风格】整体 200-400 字,细节饱满、画面感强、可直接指导拍摄;写成连贯的导演阐述(可用时间段作分隔),不要分点小标题,不要解释,只输出提示词本身。`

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
      { id: `${p}_vidp`, type: "agent", config: agent(VID_SYSTEM, "本组场景:{{input.场景}}\n整体运镜:{{input.运镜}}\n时长:{{input.时长秒}} 秒\n与上一组的衔接:{{input.衔接}}\n组内分镜(快剪时间线):{{input.分镜}}\n口播字幕(把握情绪基调):{{input.口播字幕}}\n产品一致性基准 = @图片1。请产出这一组【详细】的 Seedance 视频提示词。") },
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
        name: "经典可乐 · 60s 年轻宣传片(5 分镜组)",
        kind: "product_promo",
        description: "黑金电影感 · 5 组×12s 连续弧线 · 组间衔接 · 详细导演提示词 · 参考图一致性",
        schema: CONTENT_SCHEMA as never,
        data: CONTENT_DATA,
      },
      prisma as never,
    )
    record(`CONTENT_ID ${content.id}`)

    // 2) 搭图 + 复刻 processAgentGraph 校验链(组数取内容里分镜组的条数)
    const raw = buildColaGraph(content.id, CONTENT_DATA.分镜组.length)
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
      data: { projectId: PROJECT_ID, createdById: USER_ID, name: "经典可乐 · 60s 分镜组工作流", status: "draft", graph: graph as never },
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

// 廉价预览:让升级后的导演 agent 为某一组写详细提示词(仅 chat,验证"提示词详细度")
describe.skipIf(stage !== "prompt-preview")("预览:详细视频提示词(chat only)", () => {
  it("为第 2 组(街头·热浪)产出详细提示词", async () => {
    const { createEvolinkClient } = await import("@/lib/ai/evolink")
    const c = createEvolinkClient({
      apiKey: process.env.EVOLINK_API_KEY ?? "",
      baseUrl: process.env.EVOLINK_BASE_URL || undefined,
    })
    const g = CONTENT_DATA.分镜组[1]
    const userPrompt =
      `本组场景:${g.场景}\n整体运镜:${g.运镜}\n时长:${g.时长秒} 秒\n与上一组的衔接:${g.衔接}\n` +
      `组内分镜(快剪时间线):${JSON.stringify(g.分镜)}\n口播字幕(把握情绪基调):${g.口播字幕}\n` +
      `产品一致性基准 = @图片1。请产出这一组【详细】的 Seedance 视频提示词。`
    const text = await c.chatComplete({
      messages: [
        { role: "system", content: VID_SYSTEM },
        { role: "user", content: userPrompt },
      ],
    })
    record(`PROMPT_PREVIEW_LEN ${text.length}`)
    record(`PROMPT_PREVIEW_TEXT\n${text}`)
    expect(text.length).toBeGreaterThan(150)
  }, 120_000)
})

// 从最近一次 run 已生成的素材重跑 compose(不重生成 Seedance),用于诊断/修复剪辑
describe.skipIf(stage !== "recompose")("从最近 run 的产物重跑 compose", () => {
  it("取最近 run 的 g*_video/g*_tts → compose", async () => {
    const { prisma } = await import("@/lib/db")
    const { composeNode } = await import("@/lib/workflow/nodes/compose")

    const run = (await prisma.workflowRun.findFirst({
      where: { projectId: PROJECT_ID },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, steps: { select: { nodeId: true, output: true } } },
    })) as { id: string; status: string; steps: { nodeId: string; output: unknown }[] } | null
    if (!run) throw new Error("找不到运行")
    record(`RECOMPOSE_RUN ${run.id} status=${run.status}`)

    const stepMap = new Map(
      run.steps.map((s) => [s.nodeId, s.output as Record<string, unknown> | null]),
    )
    const n = CONTENT_DATA.分镜组.length
    const videos: unknown[] = []
    const audios: unknown[] = []
    for (let k = 1; k <= n; k++) {
      videos.push(stepMap.get(`g${k}_video`)?.video)
      audios.push(stepMap.get(`g${k}_tts`)?.audio)
    }
    record(`RECOMPOSE_INPUTS videos=${videos.filter(Boolean).length}/${n} audios=${audios.filter(Boolean).length}/${n}`)

    const out = await composeNode.execute({
      inputs: { videos, audios, captions: CONTENT_DATA.分镜组 },
      config: { bgmUrl: BGM_URL, subtitleTemplate: "lowerThird", subtitlePosition: "bottom-left", accentColor: "#C9A24B", fps: 30, width: 1920, height: 1080 },
      inputParams: {},
      ai: null,
      agentModel: null,
      projectId: PROJECT_ID,
      renderVideo: async (o) => {
        const { renderPromoVideo } = await import("@/lib/video/render")
        return renderPromoVideo(o)
      },
    })
    record(`RECOMPOSE ${JSON.stringify(out.video)}`)
    expect((out.video as { url?: string })?.url).toMatch(/^https?:\/\//)
  }, 1_800_000)
})
