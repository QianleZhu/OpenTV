"use client"

import { useState, useCallback, useEffect } from "react"
import { motion, AnimatePresence } from "motion/react"

type ConfirmOptions = {
  title: string
  message?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export function useConfirm() {
  const [isOpen, setIsOpen] = useState(false)
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const [resolveFn, setResolveFn] = useState<((value: boolean) => void) | null>(null)

  const confirm = useCallback((opts: ConfirmOptions) => {
    setOptions(opts)
    setIsOpen(true)
    return new Promise<boolean>((resolve) => {
      setResolveFn(() => resolve)
    })
  }, [])

  const handleClose = useCallback(() => {
    setIsOpen(false)
    resolveFn?.(false)
  }, [resolveFn])

  const handleConfirm = useCallback(() => {
    setIsOpen(false)
    resolveFn?.(true)
  }, [resolveFn])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, handleClose])

  const dialog = (
    <AnimatePresence>
      {isOpen && options && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-ink/40"
            onClick={handleClose}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.15 }}
              className="pointer-events-auto w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-lg"
              role="dialog"
              aria-modal="true"
            >
              <h2 className="mb-2 font-semibold text-ink">{options.title}</h2>
              {options.message && (
                <p className="text-sm text-muted-foreground">{options.message}</p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  onClick={handleClose}
                  className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-muted"
                >
                  {options.cancelText || "取消"}
                </button>
                <button
                  onClick={handleConfirm}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-90 ${
                    options.danger ? "bg-destructive text-white" : "bg-ink text-paper"
                  }`}
                >
                  {options.confirmText || "确认"}
                </button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )

  return { confirm, dialog }
}
