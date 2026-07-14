// 内容库模板:每个模板 = 一套预置好的「结构(schema)」+ 显示信息。
// 创作者新建时先选模板,直接得到友好表单,不必自己定义字段(更不必碰 JSON)。
// 底层仍写入 ContentObject.schema/data;kind 记模板 id,仅作来源标识,不再驱动专属渲染。

import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

export type ContentTemplate = {
  /// 模板 id,同时写入 ContentObject.kind(仅标识来源,不做专属渲染)
  id: string
  /// 显示名(创作者可见)
  name: string
  /// 图标键,由选择器映射到 lucide 图标
  icon: string
  /// 一句话说明这个模板适合装什么
  description: string
  /// 预置结构;创作者据此填内容
  schema: SchemaFieldRow[]
}

/// 便捷构造:一个对象元素的数组字段(如「章节」=对象列表)
function objectList(key: string, fields: SchemaFieldRow[], description = ""): SchemaFieldRow {
  return {
    key,
    type: "array",
    description,
    items: { key: "", type: "object", description: "", fields },
  }
}

const str = (key: string, description = ""): SchemaFieldRow => ({ key, type: "string", description })
const num = (key: string, description = ""): SchemaFieldRow => ({ key, type: "number", description })

export const CONTENT_TEMPLATES: ContentTemplate[] = [
  {
    id: "novel",
    name: "小说 / 故事",
    icon: "book",
    description: "标题、简介和一章章正文",
    schema: [
      str("标题"),
      str("简介", "一句话故事梗概"),
      objectList("章节", [str("标题"), str("正文")]),
    ],
  },
  {
    id: "characters",
    name: "角色设定",
    icon: "users",
    description: "一组角色的名字、简介、外貌",
    schema: [objectList("角色", [str("名字"), str("简介"), str("外貌")])],
  },
  {
    id: "product_line",
    name: "产品线",
    icon: "package",
    description: "一系列产品的名字、口味、主色、画面",
    schema: [
      objectList("产品", [
        str("名字"),
        str("口味"),
        str("主色"),
        str("画面", "这个产品的宣传画面"),
      ]),
    ],
  },
  {
    id: "storyboard",
    name: "分镜脚本",
    icon: "clapperboard",
    description: "一镜一镜的画面、时长、台词",
    schema: [
      objectList("镜头", [str("画面描述"), num("时长秒"), str("台词")]),
    ],
  },
  {
    id: "blank",
    name: "空白 / 自定义",
    icon: "file-plus",
    description: "从零开始,自己决定有哪些部分",
    schema: [],
  },
]

export function getTemplate(id: string | null | undefined): ContentTemplate | undefined {
  return id ? CONTENT_TEMPLATES.find((t) => t.id === id) : undefined
}
