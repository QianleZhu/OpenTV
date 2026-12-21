"use client"

import { useCanvasStore } from "../canvas-context"

// 文本节点:富文本剧本 / 文案 / 灵感(Tiptap)。
// 拖动:顶部把手(整条 cursor-grab)拖节点;编辑区留给打字(nodrag)。
// 尺寸:选中时 NodeResizer 四边四角可拽,上下左右拉伸(尺寸随节点持久化)。
// data = { title, content(HTML) }。

import { memo, useEffect, useReducer, useRef, type ReactNode } from "react"
import { NodeResizer, NodeToolbar, Position, type NodeProps } from "@xyflow/react"
import { EditorContent, useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { NodePorts } from "./node-ports"
import {
  Bold,
  GripHorizontal,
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
  "h-full text-[13px] leading-relaxed text-ink outline-none [&_h1]:my-1.5 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:my-1.5 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:my-1 [&_h3]:text-sm [&_h3]:font-medium [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_hr]:my-2 [&_hr]:border-t [&_hr]:border-border [&_strong]:font-semibold"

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

/// 外部传来的正文该不该灌进编辑器。抽成纯函数是为了能单测 ——
/// 「编辑器不跟着外部数据变」这类 bug 从界面上看是「AI 说写了但没写」,极难归因。
///
/// 两道闸:
///   ① 正在编辑就不灌 —— 那多半是自己刚敲的字通过 onUpdate 绕回来了,灌回去会打断输入
///   ② 和编辑器现有 HTML 一致就不灌 —— 否则每次回流都重设文档,光标被踢到末尾
export function shouldAdoptExternalContent(
  incoming: string,
  current: string,
  isFocused: boolean,
): boolean {
  if (isFocused) return false
  return incoming !== current
}

export const TextNode = memo(function TextNode({ id, data, selected }: NodeProps) {
  const { updateNodeData } = useCanvasStore(s => s.graph)
  const d = (data ?? {}) as TextNodeData
  const [, force] = useReducer((x: number) => x + 1, 0)

  const editor = useEditor({
    extensions: [StarterKit],
    content: d.content ?? "",
    immediatelyRender: false,
    editorProps: { attributes: { class: PROSE } },
    onUpdate: ({ editor }) => updateNodeData(id, { content: editor.getHTML() }),
  })

  useEffect(() => {
    if (!editor) return
    const fn = () => force()
    editor.on("transaction", fn)
    return () => {
      editor.off("transaction", fn)
    }
  }, [editor])

  // 外部改了正文(侧边 Agent 的 update_node、撤销、多端同步)→ 灌进编辑器。
  //
  // **必须有这一段**:useEditor 的 content 只在初始化时读一次,之后 data.content 再变
  // 编辑器也不知道 —— 症状是「Agent 说写好了,标题变了、正文还是空的」(标题是直接
  // 渲染 d.title,所以它看起来正常,更容易让人以为是模型没写)。
  //
  // 两道闸避免打断正在打字的人:
  //   ① 正在编辑(focused)就不灌 —— 那多半是自己刚敲的字通过 onUpdate 绕回来了
  //   ② 内容和编辑器现有 HTML 一致就不灌 —— 否则每次 onUpdate 回流都会重设文档,
  //      光标被踢到末尾
  const incoming = d.content ?? ""
  const incomingRef = useRef(incoming)
  useEffect(() => {
    incomingRef.current = incoming
    if (!editor) return
    if (!shouldAdoptExternalContent(incoming, editor.getHTML(), editor.isFocused)) return
    // emitUpdate:false —— 灌回来的内容不该再触发 onUpdate 写一次库(会绕成环)
    editor.commands.setContent(incoming, { emitUpdate: false })
  }, [editor, incoming])

  // 编辑期间延后的远端更新，在失焦时补采纳。
  useEffect(() => {
    if (!editor) return
    const onBlur = () => {
      if (shouldAdoptExternalContent(incomingRef.current, editor.getHTML(), false)) {
        editor.commands.setContent(incomingRef.current, { emitUpdate: false })
      }
    }
    editor.on("blur", onBlur)
    return () => {
      editor.off("blur", onBlur)
    }
  }, [editor])

  return (
    // 外层容器不裁剪:让连接端点圆球能露在节点外;缩放手柄/工具栏也定位在这一层
    <div className="relative h-full w-full">
      {/* 选中后四边和四角均可调整尺寸，端口保持可点击。 */}
      <NodeResizer
        isVisible={selected}
        minWidth={260}
        minHeight={160}
        color="var(--vermilion)"
        handleClassName="!rounded-full !border-card"
      />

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

      {/* 内层卡片:裁圆角、承载内容(端点/缩放手柄在外层,不被裁) */}
      <div
        className={cn(
          "flex h-full w-full cursor-grab flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
      {/* 顶部拖动把手(整条可拖) + 标题 */}
      <div className="flex shrink-0 cursor-grab items-center gap-1.5 border-b border-border px-2.5 py-2 active:cursor-grabbing">
        <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
        <input
          value={d.title ?? ""}
          onChange={(e) => updateNodeData(id, { title: e.target.value })}
          placeholder="未命名文本"
          className="nodrag w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground/50"
        />
      </div>

      {/* 富文本正文(编辑区,不拖;撑满剩余高度可滚动;文本光标而非拖动手型) */}
      <div className="nodrag nowheel min-h-0 flex-1 cursor-text overflow-y-auto px-3 py-2.5">
        <EditorContent editor={editor} className="h-full" />
      </div>

      </div>

      <NodePorts input={false} />
    </div>
  )
})
