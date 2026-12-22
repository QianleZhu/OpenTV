// 导出分镜组素材包(zip):分镜视频组/分镜图组 → 按分镜顺序命名(01.mp4、02.mp4…),
// 给「生成完去剪映精剪」的用户 —— 序号即时间轴顺序,拖上轨道就能排。
//
// 包里有什么:
//   01.mp4 / 01.png…   每格分镜(按 shots 数组的位置命名;中间缺的格子序号跳过,
//                       这样文件名永远对得上工作台里的镜号)
//   分镜对照.txt        每镜的时长/景别/台词,排轨道时当对照表
//   注意.txt            缺失清单(有格子没生成时才有)
//
// STORE 不压缩:mp4/png 本来就是压缩格式,DEFLATE 压不小还烧 CPU(同 episode export 的实测教训)。
import { exportZip, type ZipAsset } from "@/lib/media/export-zip"
import { NextRequest } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { getStoryboard } from "@/lib/script/store"

export const maxDuration = 300 // 一组 20+ 条视频从 OSS 拉回来再打包,给足时间

type Ctx = { params: Promise<{ projectId: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const nodeId = request.nextUrl.searchParams.get("nodeId")?.trim()
  const kind = request.nextUrl.searchParams.get("kind")
  if (!nodeId || (kind !== "videos" && kind !== "frames")) {
    return Response.json({ error: "缺少 nodeId / kind(videos|frames)" }, { status: 400 })
  }

  const record = await getStoryboard(projectId, nodeId)
  if (!record) return Response.json({ error: "分镜记录不存在" }, { status: 404 })
  const shots = record.shots
  const label = kind === "videos" ? "视频" : "分镜图"
  if (!shots.some((s) => (kind === "videos" ? s.videoUrl : s.frameUrl))) {
    return Response.json({ error: `这一组还没有生成好的${label},没什么可下载的` }, { status: 400 })
  }

  // 下载前校验权限和素材状态，便于页面展示错误。
  if (request.nextUrl.searchParams.has("check")) return new Response(null, { status: 204 })
  const assets: ZipAsset[] = []
  const notes: Record<string, string> = {}
  const missing: string[] = []

  // 按 shots 数组的位置命名,单格失败/缺失不挡整包
  for (const [i, shot] of shots.entries()) {
    const no = String(i + 1).padStart(2, "0")
    const url = kind === "videos" ? shot.videoUrl : shot.frameUrl
    if (!url) {
      missing.push(`第 ${no} 镜还没有${label}`)
      continue
    }
    const ext =
      kind === "videos"
        ? (url.match(/\.(mp4|webm|mov)(\?|$)/i)?.[1]?.toLowerCase() ?? "mp4")
        : (url.match(/\.(png|jpe?g|webp)(\?|$)/i)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png")
    assets.push({ name: `${no}.${ext}`, url, label: `第 ${no} 镜${label}` })
  }

  // 分镜对照.txt:序号 ↔ 时长/景别/台词,剪辑排轨道时当对照表
  const sheet = shots
    .map((s, i) => {
      const no = String(i + 1).padStart(2, "0")
      const parts = [
        `【${no}】${s.duration ? `${s.duration}s` : ""}${s.shotSize ? ` · ${s.shotSize}` : ""}`,
        s.scene ? `  画面:${s.scene}` : "",
        s.dialogue ? `  台词:${s.dialogue}` : "",
      ].filter(Boolean)
      return parts.join("\n")
    })
    .join("\n\n")
  notes["分镜对照.txt"] = sheet + "\n"

  const filename = `分镜${label}包.zip`

  return new Response(exportZip(assets, notes, missing, request.signal), {
    headers: {
      "Content-Type": "application/zip",
      // 中文文件名走 RFC 5987 的 filename*,再给个 ASCII 兜底
      "Content-Disposition": `attachment; filename="storyboard-${kind}.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  })
}
