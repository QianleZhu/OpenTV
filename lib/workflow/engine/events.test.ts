import { describe, expect, it, vi } from "vitest"
import { emitRunEvent, subscribeRunEvents, type RunEvent } from "./events"

describe("run event registry", () => {
  it("delivers events to subscribers of the same run", () => {
    const seen: RunEvent[] = []
    const unsubscribe = subscribeRunEvents("run-1", (e) => seen.push(e))

    emitRunEvent("run-1", { type: "run", status: "running", progress: 0 })
    expect(seen).toHaveLength(1)
    unsubscribe()
  })

  it("does not leak events across runs", () => {
    const listener = vi.fn()
    const unsubscribe = subscribeRunEvents("run-a", listener)

    emitRunEvent("run-b", { type: "run", status: "running", progress: 0 })
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("stops delivering after unsubscribe and cleans up", () => {
    const listener = vi.fn()
    const unsubscribe = subscribeRunEvents("run-1", listener)
    unsubscribe()

    emitRunEvent("run-1", { type: "run", status: "succeeded", progress: 100 })
    expect(listener).not.toHaveBeenCalled()
  })

  it("supports multiple subscribers on one run", () => {
    const a = vi.fn()
    const b = vi.fn()
    const ua = subscribeRunEvents("run-1", a)
    const ub = subscribeRunEvents("run-1", b)

    emitRunEvent("run-1", {
      type: "step",
      nodeId: "n1",
      status: "running",
    })
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    ua()
    ub()
  })
})
