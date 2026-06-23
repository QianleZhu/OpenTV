'use client'

import { useCallback, useRef, useState } from 'react'
import NextImage from 'next/image'
import { AnimatePresence, motion } from 'motion/react'
import {
  AudioLines,
  Brain,
  Check,
  Clapperboard,
  FileText,
  Film,
  Image as ImageIcon,
  Loader,
  Play,
  RotateCcw,
  Send,
} from 'lucide-react'
import { Reveal } from '@/components/reveal'
import {
  INSPIRATIONS,
  NODES,
  THINKING_STEPS,
  USER_PROMPT,
  type WorkflowNode,
} from './demo-data'

type Phase = 'idle' | 'thinking' | 'inspirations' | 'producing'
type NodeStatus = 'pending' | 'running' | 'done'

const iconMap = {
  FileText,
  Image: ImageIcon,
  AudioLines,
  Clapperboard,
  Film,
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const relationColor: Record<string, string> = {
  呼应: 'text-vermilion border-vermilion/40 bg-vermilion/5',
  承接: 'text-sage border-[color:var(--sage)]/40 bg-[color:var(--sage)]/10',
  独立: 'text-muted-foreground border-border bg-muted',
}

export function Demo() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [visibleThinking, setVisibleThinking] = useState(0)
  const [selectedEp, setSelectedEp] = useState<string | null>(null)
  const [nodeStatus, setNodeStatus] = useState<Record<string, NodeStatus>>({})
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null)
  const runId = useRef(0)

  const reset = useCallback(() => {
    runId.current++
    setPhase('idle')
    setVisibleThinking(0)
    setSelectedEp(null)
    setNodeStatus({})
    setActiveNodeId(null)
  }, [])

  const handleSend = useCallback(async () => {
    const id = ++runId.current
    const alive = () => id === runId.current
    setSelectedEp(null)
    setNodeStatus({})
    setActiveNodeId(null)
    setVisibleThinking(0)
    setPhase('thinking')
    await wait(450)
    for (let i = 0; i < THINKING_STEPS.length; i++) {
      await wait(820)
      if (!alive()) return
      setVisibleThinking(i + 1)
    }
    await wait(650)
    if (!alive()) return
    setPhase('inspirations')
  }, [])

  const selectInspiration = useCallback(async (ep: string) => {
    const id = ++runId.current
    const alive = () => id === runId.current
    setSelectedEp(ep)
    setActiveNodeId(null)
    setPhase('producing')
    const init: Record<string, NodeStatus> = {}
    NODES.forEach((n) => (init[n.id] = 'pending'))
    setNodeStatus({ ...init })
    await wait(400)
    for (const n of NODES) {
      if (!alive()) return
      setNodeStatus((s) => ({ ...s, [n.id]: 'running' }))
      await wait(1050)
      if (!alive()) return
      setNodeStatus((s) => ({ ...s, [n.id]: 'done' }))
      setActiveNodeId(n.id)
      await wait(220)
    }
  }, [])

  const activeNode = NODES.find((n) => n.id === activeNodeId) ?? null
  const selectedInspiration = INSPIRATIONS.find((i) => i.ep === selectedEp)

  return (
    <section id="demo" className="relative border-t border-border bg-card/40 py-28 sm:py-36">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <span className="text-xs uppercase tracking-[0.3em] text-vermilion">
              实时演示 · Live Demo
            </span>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="mt-6 font-heading text-4xl font-medium leading-tight tracking-tight text-ink text-balance sm:text-5xl">
              说个想法,看它怎么变成片
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="mt-5 leading-relaxed text-foreground/70 text-pretty">
              左边和 Agent 聊,看它怎么把你的想法发散成一条条灵感;右边挑一条,看它一步步做成视频——每个步骤都能点开,看它正在调用什么、想什么、做出了什么。
            </p>
          </Reveal>
        </div>

        <Reveal delay={1}>
          <div className="mt-14 grid gap-px overflow-hidden rounded-3xl border border-border bg-border lg:grid-cols-2">
            {/* LEFT · planning layer */}
            <div className="flex min-h-[520px] flex-col bg-background p-6 sm:p-8">
              <PanelHeader
                tag="Agent · 和你对话"
                title="说出你的想法"
                accent
                right={
                  phase !== 'idle' ? (
                    <button
                      onClick={reset}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-vermilion"
                    >
                      <RotateCcw className="h-3 w-3" /> 重置
                    </button>
                  ) : null
                }
              />

              <div className="mt-6 flex-1 space-y-4">
                {phase === 'idle' ? (
                  <div className="flex h-full flex-col">
                    <div className="rounded-2xl border border-border bg-card p-4">
                      <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                        你的想法
                      </p>
                      <p className="mt-2 leading-relaxed text-foreground/90">
                        {USER_PROMPT}
                      </p>
                    </div>
                    <button
                      onClick={handleSend}
                      className="mt-4 inline-flex items-center justify-center gap-2 self-start rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-transform hover:-translate-y-0.5"
                    >
                      发送给策划 Agent <Send className="h-4 w-4" />
                    </button>
                    <p className="mt-auto pt-6 text-xs text-muted-foreground">
                      像聊天一样说出你想要什么。Agent 会顺着你的想法,帮你想出一条条能拍的灵感。
                    </p>
                  </div>
                ) : (
                  <>
                    {/* user message */}
                    <motion.div
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-primary px-4 py-3 text-sm leading-relaxed text-primary-foreground"
                    >
                      {USER_PROMPT}
                    </motion.div>

                    {/* thinking */}
                    <div className="rounded-2xl border border-border bg-card p-4">
                      <div className="flex items-center gap-2 text-sm font-medium text-ink">
                        <Brain className="h-4 w-4 text-vermilion" />
                        Agent 思考中
                        {phase === 'thinking' && (
                          <span className="ml-1 flex gap-0.5">
                            {[0, 1, 2].map((d) => (
                              <motion.span
                                key={d}
                                className="h-1 w-1 rounded-full bg-vermilion"
                                animate={{ opacity: [0.2, 1, 0.2] }}
                                transition={{
                                  duration: 1,
                                  repeat: Infinity,
                                  delay: d * 0.2,
                                }}
                              />
                            ))}
                          </span>
                        )}
                      </div>
                      <ul className="mt-3 space-y-2">
                        <AnimatePresence>
                          {THINKING_STEPS.slice(0, visibleThinking).map((s) => (
                            <motion.li
                              key={s}
                              initial={{ opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              className="flex gap-2 text-xs leading-relaxed text-foreground/70"
                            >
                              <Check className="mt-0.5 h-3 w-3 shrink-0 text-sage" />
                              {s}
                            </motion.li>
                          ))}
                        </AnimatePresence>
                      </ul>
                    </div>

                    {/* inspirations */}
                    {(phase === 'inspirations' || phase === 'producing') && (
                      <div className="space-y-3">
                        <p className="text-xs text-muted-foreground">
                          想出 3 条灵感,集集相互呼应 ——
                          <span className="text-vermilion"> 点一条,交给工作流去做 →</span>
                        </p>
                        {INSPIRATIONS.map((insp, i) => {
                          const active = insp.ep === selectedEp
                          return (
                            <motion.button
                              key={insp.ep}
                              initial={{ opacity: 0, y: 16 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: i * 0.12 }}
                              onClick={() => selectInspiration(insp.ep)}
                              className={`group block w-full rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 ${
                                active
                                  ? 'border-vermilion bg-vermilion/5 shadow-md'
                                  : 'border-border bg-card hover:border-vermilion/50'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-heading text-sm text-muted-foreground">
                                  EP.{insp.ep}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] ${relationColor[insp.relationKind]}`}
                                >
                                  {insp.relationKind}
                                </span>
                              </div>
                              <p className="mt-1.5 font-medium text-ink">
                                第一人称 · {insp.role}
                              </p>
                              <p className="mt-0.5 text-sm text-foreground/70">
                                {insp.angle}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                                <span>关联:{insp.relation}</span>
                                <span>钩子:{insp.hook}</span>
                              </div>
                            </motion.button>
                          )
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* RIGHT · production layer */}
            <div className="flex min-h-[520px] flex-col bg-background p-6 sm:p-8">
              <PanelHeader tag="Agentic Workflow · 执行层" title="工作流自动开干" />

              {!selectedInspiration ? (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <div className="rounded-full border border-dashed border-border p-5">
                    <Film className="h-7 w-7 text-muted-foreground" />
                  </div>
                  <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
                    在左边点一条灵感,工作流就会自动开干:写文案 → 出画面 → 配音 →
                    运镜剪辑 → 成片。
                  </p>
                </div>
              ) : (
                <div className="mt-6 flex flex-1 flex-col">
                  <div className="rounded-xl border border-vermilion/30 bg-vermilion/5 px-4 py-2.5 text-sm text-ink">
                    正在制作 ·{' '}
                    <span className="font-medium">
                      EP.{selectedInspiration.ep} {selectedInspiration.angle}
                    </span>
                  </div>

                  {/* node rail */}
                  <div className="mt-6 flex flex-wrap items-stretch gap-2">
                    {NODES.map((node, i) => (
                      <NodeChip
                        key={node.id}
                        node={node}
                        status={nodeStatus[node.id] ?? 'pending'}
                        active={activeNodeId === node.id}
                        isLast={i === NODES.length - 1}
                        onClick={() => setActiveNodeId(node.id)}
                      />
                    ))}
                  </div>

                  {/* node detail */}
                  <div className="mt-6 flex-1">
                    <AnimatePresence mode="wait">
                      {activeNode ? (
                        <NodeDetail key={activeNode.id} node={activeNode} />
                      ) : (
                        <motion.p
                          key="hint"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="text-sm text-muted-foreground"
                        >
                          点开任意一步,看它正在调用什么、想什么、做出了什么。
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function PanelHeader({
  tag,
  title,
  accent,
  right,
}: {
  tag: string
  title: string
  accent?: boolean
  right?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <p
          className={`text-[11px] uppercase tracking-[0.24em] ${accent ? 'text-vermilion' : 'text-muted-foreground'}`}
        >
          {tag}
        </p>
        <h3 className="mt-1 font-heading text-2xl font-medium text-ink">
          {title}
        </h3>
      </div>
      {right}
    </div>
  )
}

function NodeChip({
  node,
  status,
  active,
  isLast,
  onClick,
}: {
  node: WorkflowNode
  status: NodeStatus
  active: boolean
  isLast: boolean
  onClick: () => void
}) {
  const Icon = iconMap[node.icon]
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={onClick}
        disabled={status === 'pending'}
        className={`flex flex-col items-center gap-1.5 rounded-xl border px-3.5 py-3 transition-all ${
          active
            ? 'border-vermilion bg-vermilion/5 shadow-sm'
            : status === 'done'
              ? 'border-border bg-card hover:border-vermilion/50'
              : status === 'running'
                ? 'border-vermilion/50 bg-card'
                : 'border-border bg-muted/40 opacity-60'
        } ${status !== 'pending' ? 'cursor-pointer hover:-translate-y-0.5' : 'cursor-not-allowed'}`}
      >
        <span className="relative">
          <Icon
            className={`h-5 w-5 ${active || status === 'done' ? 'text-ink' : 'text-muted-foreground'}`}
          />
          {status === 'running' && (
            <Loader className="absolute -right-2 -top-2 h-3.5 w-3.5 animate-spin text-vermilion" />
          )}
          {status === 'done' && (
            <Check className="absolute -right-2 -top-2 h-3.5 w-3.5 rounded-full bg-sage p-0.5 text-background" />
          )}
        </span>
        <span className="text-xs font-medium text-ink">{node.label}</span>
        <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
          {node.kind}
        </span>
      </button>
      {!isLast && <span className="text-vermilion/50">→</span>}
    </div>
  )
}

function NodeDetail({ node }: { node: WorkflowNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-border bg-card p-5"
    >
      <div className="flex items-center justify-between">
        <h4 className="font-heading text-lg font-medium text-ink">
          这一步:{node.label}
        </h4>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-[10px] ${
            node.kind === 'Agent'
              ? 'border-vermilion/40 bg-vermilion/5 text-vermilion'
              : 'border-border bg-muted text-muted-foreground'
          }`}
        >
          {node.kind === 'Agent' ? 'Agent · 会思考' : '工具 · 确定执行'}
        </span>
      </div>

      {/* what it's calling / thinking / using */}
      <div className="mt-4 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2.5 py-1 text-[11px] font-medium text-paper">
            <Loader className="h-3 w-3 animate-spin" />
            {node.tool}
          </span>
          {node.upstream && (
            <span className="text-[11px] text-muted-foreground">
              用到了:{node.upstream}
            </span>
          )}
        </div>
        <div className="flex gap-2 rounded-xl border border-border bg-background/60 p-3">
          <Brain className="mt-0.5 h-4 w-4 shrink-0 text-vermilion" />
          <p className="text-xs leading-relaxed text-foreground/80">
            {node.thinking}
          </p>
        </div>
      </div>

      {/* generated images */}
      {node.images && (
        <div className="mt-4">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-muted-foreground">
            生成的画面
          </p>
          <div className="grid grid-cols-3 gap-2">
            {node.images.map((src, i) => (
              <motion.div
                key={src}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.12 }}
                className="relative aspect-[9/16] overflow-hidden rounded-lg border border-border"
              >
                <NextImage
                  src={src || '/placeholder.svg'}
                  alt={`镜头 ${i + 1}`}
                  fill
                  className="object-cover"
                />
                <span className="absolute bottom-1 left-1 rounded bg-ink/60 px-1.5 py-0.5 text-[9px] text-paper backdrop-blur">
                  镜 {String(i + 1).padStart(2, '0')}
                </span>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* final video */}
      {node.video && (
        <div className="group relative mt-4 aspect-[9/16] max-h-72 overflow-hidden rounded-xl border border-border">
          <NextImage
            src={node.video || '/placeholder.svg'}
            alt="成片预览"
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
          <div className="absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-paper/90 text-ink shadow-lg transition-transform group-hover:scale-110">
            <Play className="h-5 w-5 translate-x-0.5 fill-current" />
          </div>
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between p-3 text-[11px] text-paper">
            <span className="rounded-full bg-ink/60 px-2 py-0.5 backdrop-blur">
              成片 · 1080×1920
            </span>
            <span className="rounded-full bg-ink/60 px-2 py-0.5 backdrop-blur">
              00:48
            </span>
          </div>
        </div>
      )}

      {/* produced output */}
      <dl className="mt-4 space-y-3 border-t border-border pt-4">
        {node.output.map((o) => (
          <div key={o.label} className="grid grid-cols-[64px_1fr] gap-3">
            <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {o.label}
            </dt>
            <dd className="text-sm leading-relaxed text-foreground/90">
              {o.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t border-border pt-3 text-[11px] text-muted-foreground">
        每一步都能点开看:它正在调用什么、想什么、用到了上一步的什么、又做出了什么。
      </p>
    </motion.div>
  )
}
