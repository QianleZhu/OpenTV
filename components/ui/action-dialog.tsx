"use client"

import { Dialog } from "@base-ui/react/dialog"
import { createRoot } from "react-dom/client"

// 节点可能位于缩放画布或全屏弹窗，操作确认始终挂在最上层。
export function askAction(message: string, input = false) {
  const host = document.createElement("div")
  const parent = Array.from(document.querySelectorAll("dialog:modal")).at(-1) ?? document.body
  parent.append(host)
  const root = createRoot(host)
  return new Promise<string | null>(resolve => {
    // 关闭后再卸载浮层，允许焦点回到触发按钮。
    function finish(answer: string | null) {
      resolve(answer)
      queueMicrotask(() => {
        root.unmount()
        host.remove()
      })
    }
    root.render(
      <Dialog.Root defaultOpen onOpenChange={open => { if (!open) finish(null) }}>
        <Dialog.Portal container={host}>
          <Dialog.Backdrop className="fixed inset-0 z-[210] bg-ink/40" />
          <Dialog.Popup className="fixed left-1/2 top-1/2 z-[211] w-[min(24rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-5 text-ink shadow-xl">
            <Dialog.Title className="font-medium">{input ? "新增造型" : "确认操作"}</Dialog.Title>
            <Dialog.Description className="my-3 text-sm text-muted-foreground">{message}</Dialog.Description>
            <form onSubmit={event => {
              event.preventDefault()
              const answer = input ? String(new FormData(event.currentTarget).get("name")).trim() : "ok"
              if (answer) finish(answer)
            }}>
              {input && <input name="name" aria-label="造型名称" className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-ink focus:outline-none" />}
              <div className="mt-5 flex justify-end gap-2 text-sm">
                <Dialog.Close className="rounded-lg border border-border px-3 py-1.5 hover:bg-accent">取消</Dialog.Close>
                <button type="submit" className="rounded-lg bg-ink px-3 py-1.5 text-paper hover:opacity-90">确认</button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )
  })
}
