#!/usr/bin/env node
// 把**本地**某张画布导出成一段能粘进浏览器控制台的 JS,用来覆盖**线上**同名画布。
//
//   npm run canvas:export -- <本地 projectId>
//   npm run canvas:export -- <本地 projectId> --out ~/Desktop/canvas.js
//
// 为什么走控制台而不是写数据库迁移:
//   · 迁移会跟部署捆在一起,而容器 entrypoint 是 `set -e` + migrate deploy ——
//     为一份数据搬迁把站点搞挂不值得;
//   · 控制台脚本走的是**真实 API**(PUT /api/projects/:id/canvas),
//     鉴权、项目权限、乐观锁全按线上规则来,不绕过任何检查;
//   · 想同步第二张、第三张的时候不用再写一遍迁移。
//
// 用法(生成之后):在线上打开**要被覆盖的那张画布**页面 → F12 控制台 → 粘贴 → 回车。
// 目标 projectId 从当前 URL 读,不用手输 —— 手输最容易把画布覆盖错。

import { PrismaClient } from "@prisma/client"
import { writeFileSync } from "node:fs"

const args = process.argv.slice(2)
const projectId = args.find((a) => !a.startsWith("--"))
const outIdx = args.indexOf("--out")
const outPath = outIdx >= 0 ? args[outIdx + 1] : null

if (!projectId) {
  console.error(`用法:npm run canvas:export -- <本地 projectId> [--out 文件路径]

本地 projectId 从画布 URL 里拿:http://localhost:3000/canvas/【这一段】`)
  process.exit(1)
}

const prisma = new PrismaClient()

try {
  const canvas = await prisma.canvas.findUnique({
    where: { projectId },
    select: { graph: true, updatedAt: true, project: { select: { name: true, kind: true } } },
  })

  if (!canvas) {
    // 顺手列出本地有哪些画布 —— 十有八九是 id 抄错了
    const all = await prisma.canvas.findMany({
      where: { project: { deletedAt: null } },
      select: { projectId: true, updatedAt: true, project: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take: 10,
    })
    console.error(`× 本地没有 projectId=${projectId} 的画布。\n\n本地最近的画布:`)
    for (const c of all) {
      console.error(`  ${c.projectId}  ${c.project.name}  (${c.updatedAt.toISOString().slice(0, 16).replace("T", " ")})`)
    }
    process.exit(1)
  }

  const graph = canvas.graph
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []

  // graph 里的素材 URL 带着**源项目的 id**(OSS 路径 /projects/<id>/assets/…)。
  // 本地和线上是同一个 bucket,所以原样保留才能显示;替换成目标 id 会指向不存在的对象。
  const embedded = JSON.stringify(graph).split(projectId).length - 1

  const script = `/* OpenTV 画布同步 —— 由 npm run canvas:export 生成
 * 源:本地 projectId=${projectId}(${canvas.project.name})
 * 内容:${nodes.length} 个节点 / ${edges.length} 条连线
 *
 * 用法:在线上打开【要被覆盖的那张画布】页面,F12 控制台粘贴回车。
 * 目标从当前 URL 读,不用手输。
 */
await (async () => {
  const m = location.pathname.match(/\\/canvas\\/([^/?#]+)/)
  if (!m) return console.error("× 请先打开画布页面再运行(URL 形如 /canvas/xxxx)")
  const target = m[1]

  const graph = ${JSON.stringify(graph)}

  const info = \`把 ${nodes.length} 个节点 / ${edges.length} 条连线写入画布 \${target}。\\n\\n当前画布内容会被【整张覆盖】,无法撤销。继续?\`
  if (!confirm(info)) return console.log("已取消")

  // 不传 baseVersion:这是一次有意的整张覆盖,不需要乐观锁挡
  const res = await fetch(\`/api/projects/\${target}/canvas\`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ graph }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) return console.error("× 失败", res.status, body)
  console.log("✓ 已写入,刷新页面查看。version =", body?.version)
})()
`

  if (outPath) {
    writeFileSync(outPath, script)
    console.log(`✓ 已写入 ${outPath}`)
  } else {
    console.log(script)
  }

  // 提示走 stderr,这样 `... > out.js` 重定向时不会混进脚本里
  console.error(`
─────────────────────────────────────────────
源画布:${canvas.project.name}(${canvas.project.kind})
内容  :${nodes.length} 个节点 / ${edges.length} 条连线
素材  :graph 里有 ${embedded} 处指向源项目的 OSS 路径 —— 原样保留(同一个 bucket,
        替换成目标 id 会让图全部裂掉)
下一步:线上打开要覆盖的画布 → F12 控制台 → 粘贴 → 回车(会先弹确认)
─────────────────────────────────────────────`)
} finally {
  await prisma.$disconnect()
}
