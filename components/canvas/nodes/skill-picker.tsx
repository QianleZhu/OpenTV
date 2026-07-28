"use client"

// 每步「参考技巧」选择器:脚本 / 分镜 / 生图 各自从工作区技巧库(PromptSkill)多选。
// 选中的技巧 id 存进节点(ScriptData.skills),生成时路由换成正文注入对应步骤。
// 技巧本身在 /skills 页增删改 / 上传——这里只做选择。

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { ExternalLink, Loader2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import type { StepSkills } from "@/lib/script/types"

type SkillSummary = { id: string; name: string; description?: string; category?: string }

const STEPS = [
  { key: "script", label: "脚本", hint: "提炼人物 / 场景 / 道具时参考" },
  { key: "shots", label: "分镜", hint: "拆镜头 · 景别 · 运镜 · 光影时参考" },
  { key: "image", label: "生图", hint: "写资产生图提示词时参考" },
  { key: "compose", label: "合成", hint: "合成每镜最终提示词(分镜图 + 视频运动)时参考" },
] as const

export function SkillPicker({
  value,
  onChange,
  onClose,
}: {
  value: StepSkills
  onChange: (v: StepSkills) => void
  onClose: () => void
}) {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null)

  useEffect(() => {
    let alive = true
    fetch("/api/skills", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { skills: [] }))
      .then((d: { skills?: SkillSummary[] }) => alive && setSkills(d.skills ?? []))
      .catch(() => alive && setSkills([]))
    return () => {
      alive = false
    }
  }, [])

  const toggle = (step: (typeof STEPS)[number]["key"], id: string) => {
    const cur = value[step] ?? []
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
    onChange({ ...value, [step]: next })
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-foreground/20 p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex shrink-0 items-start justify-between border-b border-border px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold text-ink">选择每步参考的技巧</p>
            <p className="mt-0.5 text-xs text-muted-foreground">来自工作区技巧库;技巧的增删改 / 上传在技巧库页</p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-auto px-5 py-4">
          {skills === null ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground/60">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : skills.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <p className="text-sm text-muted-foreground">技巧库还是空的</p>
              <a
                href="/skills"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 text-xs font-medium text-vermilion hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                去技巧库新建 / 上传
              </a>
            </div>
          ) : (
            STEPS.map((step) => {
              const selected = value[step.key] ?? []
              // 每步只列「本步分类 + 通用」的技巧;已勾选但分类不符的仍显示(可取消),避免隐藏已生效项
              const candidates = skills.filter(
                (s) => s.category === step.key || s.category === "general" || !s.category || selected.includes(s.id),
              )
              return (
                <section key={step.key}>
                  <h4 className="mb-2 text-sm font-medium text-ink">
                    {step.label}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">{step.hint}</span>
                  </h4>
                  {candidates.length === 0 ? (
                    <p className="text-xs text-muted-foreground/60">
                      暂无「{step.label}」分类的技巧——在技巧库把技巧分类设为对应步骤即可出现在这里
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {candidates.map((s) => {
                        const on = selected.includes(s.id)
                        return (
                          <button
                            key={s.id}
                            onClick={() => toggle(step.key, s.id)}
                            title={s.description || s.name}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs transition-colors",
                              on
                                ? "border-foreground bg-accent text-ink"
                                : "border-border text-muted-foreground hover:border-foreground/30 hover:text-ink",
                            )}
                          >
                            {s.name}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </section>
              )
            })
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
          <a
            href="/skills"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-ink"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            管理技巧库
          </a>
          <button
            onClick={onClose}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90"
          >
            完成
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
