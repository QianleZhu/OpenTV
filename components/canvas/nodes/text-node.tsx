"use client"

// 文本节点:画布上最基础的节点(LibTV 流程入口)——富文本剧本 / 文案 / 灵感。
// 用 Tiptap 做所见即所得编辑;选中时节点上方浮出格式工具栏(H1/H2/H3、正文、加粗/斜体、列表、分隔线)。
// data = { title, content(HTML) };编辑经 updateNodeData 写回,触发画布自动保存。

import { memo, useEffect, useReducer, type ReactNode } from "react"
import { Handle, NodeToolbar, Position, useReactFlow, type NodeProps } from "@xyflow/react"
import { EditorContent, useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import {
  Bold,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
} from "lucide-react"
import { cn } from "@/lib/utils"

export type TextNodeData = { title?: string; content?: string }

const PROSE =
  "min-h-[3.5rem] text-[13px] leading-relaxed text-ink outline-none [&_h1]:my-1.5 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:my-1.5 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:my-1 [&_h3]:text-sm [&_h3]:font-medium [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_hr]:my-2 [&_hr]:border-t [&_hr]:border-border [&_strong]:font-semibold"

function Tb({
  onClick,
  active,
  label,
  children,
}: {
  onClick: () => void
  active?: boolean
  label: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md transition-colors",
        active ? "bg-ink text-paper" : "text-muted-foreground hover:bg-accent hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}

export const TextNode = memo(function TextNode({ id, data, selected }: NodeProps) {
  const { updateNodeData } = useReactFlow()
  const d = (data ?? {}) as TextNodeData
  const [, force] = useReducer((x: number) => x + 1, 0)

  const editor = useEditor({
    extensions: [StarterKit],
    content: d.content ?? "",
    immediatelyRender: false,
    editorProps: { attributes: { class: PROSE } },
    onUpdate: ({ editor }) => updateNodeData(id, { content: editor.getHTML() }),
  })

  // 工具栏 active 态随选区/内容实时更新
  useEffect(() => {
    if (!editor) return
    const fn = () => force()
    editor.on("transaction", fn)
    return () => {
      editor.off("transaction", fn)
    }
  }, [editor])

  return (
    <div
      className={cn(
        "w-80 cursor-grab overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
        selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
      )}
    >
      {editor && (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            <Tb label="标题 1" active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
              <Heading1 className="h-4 w-4" />
            </Tb>
            <Tb label="标题 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
              <Heading2 className="h-4 w-4" />
            </Tb>
            <Tb label="标题 3" active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
              <Heading3 className="h-4 w-4" />
            </Tb>
            <Tb label="正文" active={editor.isActive("paragraph")} onClick={() => editor.chain().focus().setParagraph().run()}>
              <Pilcrow className="h-4 w-4" />
            </Tb>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <Tb label="加粗" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
              <Bold className="h-4 w-4" />
            </Tb>
            <Tb label="斜体" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
              <Italic className="h-4 w-4" />
            </Tb>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <Tb label="无序列表" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
              <List className="h-4 w-4" />
            </Tb>
            <Tb label="有序列表" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
              <ListOrdered className="h-4 w-4" />
            </Tb>
            <Tb label="分隔线" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
              <Minus className="h-4 w-4" />
            </Tb>
          </div>
        </NodeToolbar>
      )}

      {/* 头部:图标 + 标题(可作拖拽把手) */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input
          value={d.title ?? ""}
          onChange={(e) => updateNodeData(id, { title: e.target.value })}
          placeholder="未命名文本"
          className="nodrag w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground/50"
        />
      </div>

      {/* 富文本正文 */}
      <div className="nodrag nowheel max-h-80 overflow-y-auto px-3 py-2.5">
        <EditorContent editor={editor} />
      </div>

      {/* 端口:左入右出(数据引用 / 血缘) */}
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-2 !border-card !bg-muted-foreground" />
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-card !bg-vermilion" />
    </div>
  )
})
