// 视频拆解的**真实调用**测试(会计费)。用真项目的凭证与真视频跑一次完整链路。
// 它一次回答三个只能靠真跑确认的问题:
//   ① Evolink 的 /v1beta 中转到底转不转 inline 视频(inlineData)——整条路的地基
//   ② 默认 1 FPS 采样对快剪素材够不够用(转场 <1s 的会不会被漏掉)
//   ③ videoMetadata.fps 会不会被中转转发(能不能把采样率抬上去)
//
// 跑法:
//   RUN_VIDEO_SCRIPT_IT=1 IT_PROJECT_ID=<projectId> IT_VIDEO_URL=<url> npm test -- extract.integration
//   产物写到 OUT_DIR/video-script-*.md
//
// 凭证走线上同一条路(组织配置表里的 AES 密文,BETTER_AUTH_SECRET 解密),不读 .env 里的裸 key。

import { readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

// vitest 不自动加载 .env,手动灌入(要 DATABASE_URL + BETTER_AUTH_SECRET)
try {
  const raw = readFileSync(path.resolve(process.cwd(), ".env"), "utf8")
  for (const line of raw.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=["']?([^"'\n]*)["']?$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch {
  /* ignore */
}

const projectId = process.env.IT_PROJECT_ID ?? ""
const videoUrl = process.env.IT_VIDEO_URL ?? ""
const enabled = process.env.RUN_VIDEO_SCRIPT_IT === "1" && !!projectId && !!videoUrl
const OUT_DIR = process.env.OUT_DIR || tmpdir()

describe.skipIf(!enabled)("视频拆解 · 真实调用(计费,需 RUN_VIDEO_SCRIPT_IT=1)", () => {
  async function withCredentials<T>(fn: () => Promise<T>): Promise<T> {
    const { prisma } = await import("@/lib/db")
    const { resolveAiCredentials } = await import("@/lib/credentials/store")
    const { runWithAiCredentials } = await import("@/lib/ai/credentials")

    // 密钥挂在人身上不挂在项目上:用项目创建者的那把(线上跑时可用 IT_USER_ID 指定)
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { createdById: true },
    })
    if (!project) throw new Error(`项目 ${projectId} 不存在`)
    const userId = process.env.IT_USER_ID || project.createdById
    const credentials = await resolveAiCredentials(userId)
    if (!credentials) throw new Error("这个人还没配 AI 服务密钥(设置 → AI 服务)")
    try {
      return await runWithAiCredentials(credentials, fn)
    } finally {
      // 不断开的话 vitest 会因为残留的 DB 连接把整个用例判失败(断言其实都过了)
      await prisma.$disconnect().catch(() => {})
    }
  }

  /// 数出分镜描述有几行(反引号包起来、以时间戳开头的那些)——镜头数就是时间分辨率最直接的度量
  function shotLines(text: string): string[] {
    return text.split("\n").filter((l) => /^`?\s*\d{2}:\d{2}(\.\d)?\s*[–\-—]/.test(l.trim()))
  }

  // 默认拆哪种垂类由 IT_TEMPLATE 指定(general / outfit / drama);不传就是通用模板
  const templateKey = process.env.IT_TEMPLATE || undefined

  it(`整段视频 → Gemini → 分镜描述(模板=${process.env.IT_TEMPLATE || "general"})`, async () => {
    const { extractVideoScript } = await import("./extract")
    const started = Date.now()
    const result = await withCredentials(() => extractVideoScript({ videoUrl, template: templateKey }))
    const seconds = Math.round((Date.now() - started) / 1000)

    const out = path.join(OUT_DIR, "video-script.md")
    writeFileSync(out, result.text, "utf8")
    const shots = shotLines(result.text)
    const subSecond = shots.filter((l) => /\d{2}:\d{2}\.\d/.test(l)).length
    console.log(
      `${result.text.length} 字 · 分镜 ${shots.length} 行(其中 ${subSecond} 行带小数秒)· ${seconds}s · 截断=${result.trimmed}\n  → ${out}`,
    )

    // 各模板的块名不同,只断言「分块 + 有不确定块 + 有逐镜行」这三条共同骨架
    expect(result.text).toMatch(/【[^】]+】/)
    expect(result.text).toContain("【不确定")
    expect(shots.length).toBeGreaterThan(3)
  }, 900_000)
})
