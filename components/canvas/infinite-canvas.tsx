"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useStoryboardStatus } from "./nodes/storyboard-writes"
import { AnimatePresence, motion } from "motion/react"
import { ReactFlowProvider, useReactFlow, type Node } from "@xyflow/react"
import { createCanvasStore, type CanvasProject } from "./store/canvas-store"
import { CanvasViewport } from "./canvas-viewport"
import { CanvasEditWorkspace } from "./nodes/composition-node"
import { ComposeSelection } from "./nodes/compose-video"
import { CanvasTokens } from "./canvas-tokens"
import { useCanvasSave } from "./store/use-canvas-save"
export type { CanvasGraph } from "./store/canvas-store"
import "@xyflow/react/dist/style.css"
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, FolderOpen, Plus, Sparkles, Upload } from "lucide-react"
import { animate, stagger } from "animejs"
import { uid } from "@/lib/uid"
import { CanvasAgentPanel } from "./canvas-agent-panel"
import { AssetLibrary } from "./asset-library"
import { CanvasContext, useCanvasStore, uploadMedia } from "./canvas-context"
import { NODE_CATALOG } from "./nodes/registry"

/// Agent 侧栏宽度。下限保证输入框和 chips 还排得开,上限别把画布挤没了
const AGENT_WIDTH_MIN = 320
const AGENT_WIDTH_MAX = 720
const AGENT_WIDTH_KEY = "opentv.canvas.agentWidth"

const clampAgentWidth = (w: number) => Math.min(AGENT_WIDTH_MAX, Math.max(AGENT_WIDTH_MIN, Math.round(w)))

/// 项目切换时同时重建业务状态和 React Flow 内部测量缓存。
export function InfiniteCanvas(props: CanvasProject) {
  return <CanvasProvider key={props.projectId} {...props} />
}

/// 首次挂载时使用服务端图初始化，避免父级刷新覆盖本地编辑。
function CanvasProvider(props: CanvasProject) {
  const [store] = useState(() => createCanvasStore(props))
  return (
    <CanvasContext.Provider value={store}>
      <ReactFlowProvider>
        <CanvasInner />
        <CanvasEditWorkspace />
      </ReactFlowProvider>
    </CanvasContext.Provider>
  )
}

/// 工作区只订阅共享面板与空画布状态。
function CanvasInner() {
  const { ready, flush, keepLocal, adoptRemote, exportDraft } = useCanvasSave()
  const conflictInfo = useCanvasStore(s => s.conflictInfo)
  const conflictNodeTitle = useCanvasStore(s => {
    const target = s.conflictInfo?.id ? s.nodes.find(n => n.id === s.conflictInfo?.id) : undefined
    return (target?.data as { title?: string } | undefined)?.title || s.conflictInfo?.id
  })
  const projectId = useCanvasStore(s => s.projectId)
  const projectName = useCanvasStore(s => s.projectName)
  const isEmpty = useCanvasStore(s => !s.nodes.length) && ready
  const status = useCanvasStore(s => s.saveStatus)
  const story = useStoryboardStatus(projectId)
  const failed = story === "failed" || ["failed", "localError", "blocked"].includes(status)
  const label = status === "localError" ? "本地保存失败" : story === "failed" ? "分镜保存失败"
    : failed ? "同步失败" : status === "unauthorized" ? "请重新登录"
    : status === "conflict" ? "版本冲突" : status === "saving" ? "同步中"
    : status === "pending" || story === "pending" ? "待同步" : "已同步"
  const { insertGraph } = useCanvasStore(s => s.graph)
  const { agentOpen, agentWidth, assetLibOpen, addOpen, ctxMenu, ctxView } = useCanvasStore(s => s.ui)
  const setUI = useCanvasStore(s => s.setUI)
  // 侧栏宽度:先用默认值渲染,挂载后再读 localStorage —— 服务端没有 window,
  // 直接在 useState 里读会让首屏和客户端不一致(hydration 报错)
  const [resizing, setResizing] = useState(false)
  useEffect(() => {
    // 异步一跳再 setState:effect 体内同步 setState 有 lint 规则拦(会引发级联渲染)。
    // 不在 useState 初值里读 localStorage —— 那会让服务端渲染出的宽度和客户端不一致
    const t = setTimeout(() => {
      const saved = Number(window.localStorage.getItem(AGENT_WIDTH_KEY))
      if (Number.isFinite(saved) && saved > 0) setUI({ agentWidth: clampAgentWidth(saved) })
    }, 0)
    return () => clearTimeout(t)
  }, [setUI])
  const introRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLDivElement>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const pendingPosRef = useRef<{ x: number; y: number } | null>(null)
  const rf = useReactFlow()

  // 空状态入场动效(anime.js v4)
  useEffect(() => {
    if (!isEmpty || !introRef.current) return
    const items = introRef.current.querySelectorAll("[data-intro]")
    animate(items, {
      opacity: [0, 1],
      translateY: [14, 0],
      scale: [0.98, 1],
      delay: stagger(80, { start: 60 }),
      duration: 640,
      ease: "out(3)",
    })
  }, [isEmpty])

  // 添加节点菜单:点击外部关闭
  useEffect(() => {
    if (!addOpen) return
    const onDown = (e: PointerEvent) => {
      if (!addRef.current?.contains(e.target as HTMLElement)) setUI({ addOpen: false })
    }
    window.addEventListener("pointerdown", onDown)
    return () => window.removeEventListener("pointerdown", onDown)
  }, [addOpen, setUI])


  const addNode = useCallback(
    (type: string, screen?: { x: number; y: number }) => {
      const cat = NODE_CATALOG.find((c) => c.type === type)
      if (!cat) return
      const position = rf.screenToFlowPosition(
        screen ?? { x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 - 120 },
      )
      const node: Node = { id: uid(), type, position, data: { ...cat.defaultData } }
      // 文本节点可缩放:给个初始尺寸作 NodeResizer 基准(其余节点内容自适应)
      if (type === "text") {
        node.width = 340
        node.height = 260
      }
      insertGraph(node)
      setUI({ addOpen: false, ctxMenu: null })
    },
    [rf, insertGraph, setUI],
  )

  // 右键「上传」:选文件 → 上传 OSS → 按 kind 在该位置建对应媒体节点
  const startUpload = useCallback((screen: { x: number; y: number }) => {
    pendingPosRef.current = screen
    setUI({ ctxMenu: null })
    uploadInputRef.current?.click()
  }, [setUI])

  const onUploadFile = useCallback(
    async (file?: File | null) => {
      if (!file) return
      try {
        const r = await uploadMedia(projectId, file)
        const screen = pendingPosRef.current ?? {
          x: window.innerWidth / 2 - 200,
          y: window.innerHeight / 2 - 120,
        }
        const position = rf.screenToFlowPosition(screen)
        insertGraph([
          {
            id: uid(),
            type: r.kind,
            position,
            // uploaded: 纯上传的展示节点(非 AI 生成节点),不显示提示词/模型 composer
            data: { title: "", url: r.url, mediaType: r.mediaType, filename: r.filename, uploaded: true },
          },
        ])
      } catch {
        /* 上传失败:节点不创建(节点内上传有错误提示;这里静默) */
      }
    },
    [projectId, rf, insertGraph],
  )

  // 「添加节点 / 添加资源」面板(顶栏下拉 + 右键二级复用)。screen = 落点(缺省视口中心)
  const addPanel = (screen?: { x: number; y: number }) => (
    <>
      {NODE_CATALOG.map((c) =>
        c.comingSoon ? (
          <div key={c.type} className="flex w-full cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 opacity-50">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
              <c.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{c.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{c.description}</span>
            </span>
            <span className="shrink-0 text-[10px] text-muted-foreground">即将开放</span>
          </div>
        ) : (
          <button
            key={c.type}
            onClick={() => addNode(c.type, screen)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
              <c.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{c.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{c.description}</span>
            </span>
          </button>
        ),
      )}
      <div className="my-1 h-px bg-border" />
      <p className="px-2.5 py-1 text-[11px] tracking-wide text-muted-foreground">添加资源</p>
      <button
        onClick={() => {
          setUI({ addOpen: false })
          startUpload(screen ?? { x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 - 120 })
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
          <Upload className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-ink">上传</span>
          <span className="block truncate text-xs text-muted-foreground">图片 / 视频 / 音频,自动识别</span>
        </span>
      </button>
      <div className="flex w-full cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 opacity-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
          <Clock className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">从生成历史选择</span>
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">即将开放</span>
      </div>
    </>
  )

  if (!ready || status === "readonly") {
    return (
      <div className="grid h-screen place-content-center gap-4 bg-background text-sm text-ink">
        <span>{status === "readonly" ? "此画布已在其他标签页打开，请在那里编辑" :
          status === "localError" ? "本地草稿读取失败，请允许浏览器使用本地存储" : "正在打开画布…"}</span>
        {(ready || status === "localError") && <button onClick={() => location.reload()}>重新打开</button>}
      </div>
    )
  }
  // 冲突时停止自动推送，展示具体冲突项并由用户决定保留本地、采用远端或下载备份。
  if (status === "conflict") {
    return (
      <div role="alert" className="grid h-screen place-content-center gap-4 bg-background px-6 text-sm text-ink">
        <div className="max-w-md space-y-3 rounded-2xl border border-border bg-card p-6 shadow-lg">
          <strong className="block text-base">画布已在其他位置更新，检测到同项冲突</strong>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {conflictNodeTitle
              ? `冲突位置：${conflictNodeTitle}${conflictInfo?.field ? `（${conflictInfo.field}）` : ""}。`
              : "同一节点或连线存在并发修改。"}
            本地草稿仍保存在浏览器，请选择处理方式：
          </p>
          <div className="flex flex-wrap gap-2 pt-2 text-xs">
            <button
              className="rounded-full bg-ink px-4 py-2 font-medium text-paper hover:opacity-90"
              onClick={() => void keepLocal()}
            >
              保留本地修改并提交
            </button>
            <button
              className="rounded-full border border-border px-4 py-2 font-medium text-ink hover:bg-accent"
              onClick={() => void adoptRemote()}
            >
              采用服务器版本
            </button>
            <button
              className="rounded-full border border-border px-4 py-2 text-muted-foreground hover:bg-accent hover:text-ink"
              onClick={() => void exportDraft()}
            >
              下载本地备份
            </button>
          </div>
        </div>
      </div>
    )
  }
  return (
      <div className="fixed inset-0 flex bg-background" onBlur={event => {
        if (event.target.matches("input, textarea, [contenteditable=true]")) void flush()
      }}>
      {/* 画布主区 */}
      <div className="relative min-w-0 flex-1">
        <CanvasViewport />

        {/* 极轻的中心柔光 + 边缘压暗 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              "radial-gradient(ellipse 90% 80% at 50% 42%, transparent 58%, color-mix(in oklch, var(--foreground) 4%, transparent) 100%)",
          }}
        />

        {/* 顶部浮动栏 */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card/70 py-1 pl-1 pr-3 shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl">
              <button
                type="button"
                onClick={async () => {
                  if (await flush()) window.location.assign("/workspace")
                }}
                aria-label="返回工作台"
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="h-4 w-px bg-border" />
              <span className="h-1.5 w-1.5 rounded-full bg-vermilion" aria-hidden />
              <span className="ml-1.5 max-w-[28vw] truncate text-sm font-medium text-ink">{projectName}</span>
              <CanvasTokens projectId={projectId} />
              <span role="status" className="ml-2 text-xs text-muted-foreground">{label}</span>
              {(failed || status === "unauthorized") && (
                <button type="button" className="text-xs text-vermilion" onClick={() => void flush(true)}>重试</button>
              )}
            </div>

            <ComposeSelection />
            {/* 添加节点 */}
            <div ref={addRef} className="pointer-events-auto relative">
              <button
                onClick={() => setUI({ addOpen: !addOpen })}
                className="flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 text-xs font-medium text-ink shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl transition-all hover:border-foreground/20 hover:shadow-md"
              >
                <Plus className="h-3.5 w-3.5" />
                添加节点
              </button>
              {addOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-64 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
                  {addPanel(undefined)}
                </div>
              )}
            </div>
          </div>

          {!agentOpen && (
            <button
              onClick={() => setUI({ agentOpen: true })}
              className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 text-xs font-medium text-ink shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl transition-all hover:border-foreground/20 hover:shadow-md"
            >
              <Sparkles className="h-3.5 w-3.5 text-vermilion" />
              Agent
            </button>
          )}
        </header>

        {/* 空状态引导 */}
        {isEmpty && (
          <div
            ref={introRef}
            className="pointer-events-none absolute inset-0 z-[2] flex flex-col items-center justify-center px-6 text-center"
          >
            <div data-intro className="relative">
              <div aria-hidden className="absolute inset-0 -z-10 rounded-full bg-vermilion/10 blur-2xl" />
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card shadow-sm ring-1 ring-foreground/[0.03]">
                <Plus className="h-7 w-7 text-vermilion" strokeWidth={1.75} />
              </div>
            </div>
            <h2 data-intro className="mt-6 font-heading text-xl font-semibold tracking-tight text-ink">
              空白画布
            </h2>
            <p data-intro className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
              从一个文本节点开始——放进你的剧本或灵感,后续再连上更多节点。
            </p>
            <button
              data-intro
              onClick={() => addNode("text")}
              className="pointer-events-auto mt-7 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              添加文本节点
            </button>
          </div>
        )}
      </div>

      {/* 右键画布:上下文菜单(一级操作 + 二级「添加节点」) */}
      {ctxMenu && (
        <div
          className="fixed z-40 w-56 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          {ctxView === "main" ? (
            <>
              <button
                onClick={() => startUpload({ x: ctxMenu.x, y: ctxMenu.y })}
                className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
              >
                上传(图片 / 视频 / 音频)
              </button>
              <button disabled className="flex w-full cursor-not-allowed items-center rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                保存到我的资产
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                onClick={() => setUI({ ctxView: "nodes" })}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
              >
                添加节点
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
              <div className="my-1 h-px bg-border" />
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                撤销 <span className="text-xs">⌘Z</span>
              </button>
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                重做 <span className="text-xs">⇧⌘Z</span>
              </button>
              <div className="my-1 h-px bg-border" />
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                粘贴 <span className="text-xs">⌘V</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setUI({ ctxView: "main" })}
                className="mb-0.5 flex w-full items-center gap-1 rounded-lg px-2.5 py-1.5 text-left text-[11px] tracking-wide text-muted-foreground transition-colors hover:text-ink"
              >
                <ChevronLeft className="h-3 w-3" /> 返回
              </button>
              {addPanel({ x: ctxMenu.x, y: ctxMenu.y })}
            </>
          )}
        </div>
      )}

      {/* 右侧可收起、**可拖宽**的 Agent 侧栏。
          宽度记在 localStorage:聊长文和只问一句话需要的宽度完全不同,
          每次进画布都要重新拖一遍太烦 */}
      <AnimatePresence initial={false}>
        {agentOpen && (
          <motion.aside
            key="agent"
            initial={{ width: 0 }}
            // 拖动中不给动画:spring 会追着指针慢半拍,手感发黏
            animate={{ width: agentWidth }}
            exit={{ width: 0 }}
            transition={resizing ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 34 }}
            className="relative h-full shrink-0 overflow-hidden border-l border-border bg-card"
          >
            {/* 拖宽把手:压在左边框上。做宽一点(可点区 8px)但视觉只有 1px 边框 */}
            <div
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                setResizing(true)
              }}
              onPointerMove={(e) => {
                if (!resizing) return
                // 面板贴右边缘:宽度 = 视口右边到指针的距离
                setUI({ agentWidth: clampAgentWidth(window.innerWidth - e.clientX) })
              }}
              onPointerUp={(e) => {
                e.currentTarget.releasePointerCapture(e.pointerId)
                // 只在拖动结束时写入，避免首次挂载用默认宽度覆盖用户偏好。
                window.localStorage.setItem(AGENT_WIDTH_KEY, String(agentWidth))
                setResizing(false)
              }}
              className="absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize"
              title="拖动调整宽度"
            />
            <div className="absolute inset-y-0 right-0" style={{ width: agentWidth }}>
              <CanvasAgentPanel
                projectId={projectId}
                onClose={() => setUI({ agentOpen: false })}
              />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* 隐藏的媒体上传入口(右键「上传」触发) */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          void onUploadFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />

      {/* 左下角:资产库 */}
      <button
        onClick={() => setUI({ assetLibOpen: true })}
        className="fixed bottom-4 left-4 z-30 flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3.5 py-2 text-sm text-muted-foreground shadow-sm backdrop-blur-xl transition-colors hover:text-ink"
      >
        <FolderOpen className="h-4 w-4" />
        资产库
      </button>
      {assetLibOpen && (
        <AssetLibrary
          projectId={projectId}
          onClose={() => setUI({ assetLibOpen: false })}
          onAdd={(item) => {
            const position = rf.screenToFlowPosition({
              x: window.innerWidth / 2 - 160,
              y: window.innerHeight / 2 - 120,
            })
            insertGraph([
              {
                id: uid(),
                type: item.kind,
                position,
                // 从资产库放入 = 展示节点(uploaded,不带生成 composer)
                data: { title: "", url: item.url, uploaded: true },
              },
            ])
            setUI({ assetLibOpen: false })
          }}
        />
      )}
      </div>
  )
}
