import type { WorkflowNodeDefinition } from "../node-spec"

/// 引用解析(通用名字 JOIN):把切片里按名字写的引用,解析成名录里带 label 的媒体数组。
/// 一个节点 = 一次 JOIN(一个名录);多个名录链式串联(images/audios 输入透传、本次追加),
/// 如「角色解析 → 场景解析 → 参考图生视频」。漫剧、产品宣传、任意题材都是同一节点换配置:
///   - 引用路径:引用在切片里的位置(如 分镜.出场角色 / 场景 / 本期产品),沿路径遇数组自动展开
///   - 名字键 / 图片字段 / 音频字段:名录条目的键名(默认 名字/参考图/空)
/// 严谨性靠大声报错:引用查不到条目、图片字段未生产未写回 → 运行即拦下并说清缺什么,
/// 杜绝手绑素材的无声错配。音频字段缺失跳过(无台词的条目本就不需要)。
/// 纯函数:一切经输入端口流入,不碰 DB。输出带 label,下游据此自动生成 @素材N 映射行。

type MediaRef = { url: string; label: string; assetId?: string }

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null

/// 取媒体字段值 { url, assetId? } 的 url;空/形状不对返回 null
function mediaUrl(value: unknown): { url: string; assetId?: string } | null {
  const record = asRecord(value)
  const url = record?.url
  if (typeof url !== "string" || !url.trim()) return null
  const assetId = typeof record?.assetId === "string" ? record.assetId : undefined
  return { url, ...(assetId ? { assetId } : {}) }
}

/// 沿点号路径收集引用名:对象取键下降;数组对每个元素继续走剩余路径(自动展开);
/// 落点是字符串收单个,是数组收全部。去重保序(顺序即 @素材N 序号)。
function collectNames(value: unknown, segments: string[], into: string[]) {
  if (value === null || value === undefined) return
  if (Array.isArray(value)) {
    for (const item of value) collectNames(item, segments, into)
    return
  }
  if (segments.length === 0) {
    if (typeof value === "string" && value.trim() && !into.includes(value.trim())) {
      into.push(value.trim())
    }
    return
  }
  const record = asRecord(value)
  if (record) collectNames(record[segments[0]], segments.slice(1), into)
}

const str = (v: unknown, fallback = ""): string =>
  typeof v === "string" && v.trim() ? v.trim() : fallback

export const resolveRefsNode: WorkflowNodeDefinition = {
  type: "resolve_refs",
  category: "functional",
  label: "引用解析",
  description:
    "按名字把切片里的引用(如分镜的出场角色、本组场景)解析成名录里带名字标签的参考图/音频数组;引用查不到或图片未生产会直接报错拦下。多个名录用多个本节点链式串联,输出自动合并。",
  inputs: [
    // 含引用的切片(如分镜组);引用路径在配置里
    { name: "data", type: "structured" },
    // 名录:一组带名字键的条目(角色表/场景表/产品表…)
    { name: "catalog", type: "structured" },
    // 可选:上游解析结果透传(链式合并,本次解析追加在后)
    { name: "images", type: "image[]" },
    { name: "audios", type: "audio[]" },
  ],
  outputs: [
    { name: "images", type: "image[]" },
    { name: "audios", type: "audio[]" },
  ],
  configFields: [
    {
      name: "refPath",
      label: "引用路径",
      kind: "text",
      required: true,
      placeholder: "引用在切片里的位置,如 分镜.出场角色 / 场景;沿路径遇数组自动展开",
    },
    { name: "nameKey", label: "名录名字键", kind: "text", default: "名字", placeholder: "名录条目用哪个键做名字" },
    { name: "imageField", label: "图片字段", kind: "text", default: "参考图", placeholder: "取条目的哪个图片字段进 images;留空不取" },
    { name: "audioField", label: "音频字段", kind: "text", placeholder: "取条目的哪个音频字段进 audios;留空不取" },
    { name: "audioLabelSuffix", label: "音频标签后缀", kind: "text", default: "音色", placeholder: "音频 label = 名字 + 后缀(区分同名图片)" },
  ],

  async execute({ inputs, config }) {
    const refPath = str(config.refPath)
    if (!refPath) throw new Error("引用解析节点未配置「引用路径」(如 分镜.出场角色)")
    const nameKey = str(config.nameKey, "名字")
    const imageField = str(config.imageField)
    const audioField = str(config.audioField)
    const audioSuffix = str(config.audioLabelSuffix, "音色")

    // 链式透传:上游解析结果在前,本次追加在后
    const images: MediaRef[] = [...(asArray(inputs.images) as MediaRef[])]
    const audios: MediaRef[] = [...(asArray(inputs.audios) as MediaRef[])]

    const names: string[] = []
    collectNames(inputs.data, refPath.split(".").map((s) => s.trim()).filter(Boolean), names)
    // 引用为空(如组未指定场景)不是错误:只透传
    if (names.length === 0) return { images, audios }

    const catalog = asArray(inputs.catalog)
    for (const name of names) {
      const entry = catalog
        .map(asRecord)
        .find((r): r is Record<string, unknown> => !!r && r[nameKey] === name)
      if (!entry) {
        throw new Error(
          `切片引用了「${name}」,但名录里没有(按「${nameKey}」查)——检查内容库名录与引用处的名字是否一致`,
        )
      }
      if (imageField) {
        const image = mediaUrl(entry[imageField])
        if (!image) {
          throw new Error(
            `「${name}」的「${imageField}」未生产或未写回内容库——先完成前置素材生产并写回`,
          )
        }
        images.push({ ...image, label: name })
      }
      if (audioField) {
        // 音频缺失不致命:无台词的条目本就不需要音色样本
        const audio = mediaUrl(entry[audioField])
        if (audio) audios.push({ url: audio.url, label: `${name}${audioSuffix}` })
      }
    }

    return { images, audios }
  },
}
