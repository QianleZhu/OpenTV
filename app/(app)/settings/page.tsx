"use client"

import { useState } from "react"
import { AlertTriangle } from "lucide-react"
import { modelOptions } from "@/lib/ai/model-registry"

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">设置</h2>
        <p className="mt-1 text-sm text-muted-foreground">偏好、通知与账户管理。</p>
      </div>

      {/* 注:这里原来有一张「AI 服务」卡(填自己的 API Key)。2026-08-10 改成
          「全站一把平台密钥 + 所有人走积分」之后搬去了 /admin/ai —— 配 key 是运维的事,
          而用户花的是积分,让他再配一把 key 就变成两套计费同时存在。
          下面这些卡目前还是占位。 */}
      <Section title="偏好">
        <SelectRow label="界面语言" options={["简体中文", "English"]} />
        <SelectRow label="主题" options={["跟随系统", "浅色", "深色"]} />
        <SelectRow label="默认成片比例" options={["9:16 竖屏", "16:9 横屏", "1:1 方形"]} />
      </Section>

      <Section title="通知">
        <ToggleRow label="成片完成提醒" desc="工作流跑完一条成片时通知我" defaultOn />
        <ToggleRow label="积分不足预警" desc="余额低于 5,000 时提醒充值" defaultOn />
        <ToggleRow label="产品动态" desc="新模型、新功能的更新" />
        <ToggleRow label="邮件周报" desc="每周创作与用量小结" defaultOn />
      </Section>

      <Section title="创作默认值">
        <SelectRow label="对话默认模型" options={modelOptions("chat").map(({ label }) => label)} />
        <SelectRow label="出图默认模型" options={modelOptions("image").map(({ label }) => label)} />
        <ToggleRow label="自动保存灵感到资产库" desc="Agent 产出的灵感自动入库" defaultOn />
      </Section>

      {/* danger zone */}
      <section className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-destructive" />
          <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">危险操作</h3>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-ink">删除账户</p>
            <p className="text-sm text-muted-foreground">永久删除账户及所有项目、资产,无法恢复。</p>
          </div>
          <button className="shrink-0 rounded-full border border-destructive/50 px-4 py-2 text-sm text-destructive transition-colors hover:bg-destructive hover:text-paper">
            删除账户
          </button>
        </div>
      </section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 rounded-xl border border-border bg-card p-6 shadow-sm">
      <h3 className="mb-4 font-heading text-lg font-semibold tracking-tight text-ink">{title}</h3>
      <div>{children}</div>
    </section>
  )
}

function ToggleRow({
  label,
  desc,
  defaultOn = false,
}: {
  label: string
  desc: string
  defaultOn?: boolean
}) {
  const [on, setOn] = useState(defaultOn)
  return (
    <div className="flex items-center justify-between border-b border-border py-3.5 last:border-0">
      <div className="pr-6">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      <button
        role="switch"
        aria-checked={on}
        onClick={() => setOn((v) => !v)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-vermilion" : "bg-muted"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-card shadow transition-transform ${
            on ? "translate-x-[22px]" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  )
}

function SelectRow({ label, options }: { label: string; options: string[] }) {
  return (
    <div className="flex items-center justify-between border-b border-border py-3.5 last:border-0">
      <span className="text-sm text-ink">{label}</span>
      <select className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-ink outline-none transition-colors focus:border-foreground/40">
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </div>
  )
}
