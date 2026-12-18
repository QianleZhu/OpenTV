// @vitest-environment jsdom
// 通过任务事件和任务列表验证同一剪辑器可以连续打开配音候选。
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"
import { ToastProvider } from "@/components/ui/toast"
import { showSettingsSchema, videoDocSchema } from "@/lib/video-dsl/schema"
import { initializeEdit } from "@/lib/workflow/initialize-edit"
import { WorkflowWorkspace } from "./workflow-workspace"

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }))
vi.mock("next/dynamic", () => ({ default: () => () => null }))
vi.mock("./workflow-agent-panel", () => ({ WorkflowAgentPanel: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("打开新配音候选时切回片段属性，并替换上一次的试听", async () => {
  const stream = { onmessage: null as ((event: MessageEvent) => void) | null, close: vi.fn() }
  vi.stubGlobal("EventSource", vi.fn(function () { return stream }))
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  })

  const show = showSettingsSchema.parse({})
  const doc = videoDocSchema.parse({
    scenes: [{ id: "scene", kind: "story", lines: [{ id: "line", text: "台词原文" }] }],
  })
  const episode = {
    id: "episode", order: 1, title: "第一集", sceneCount: 1, lineCount: 1, imageCount: 0,
    hasAudio: false, doc, updatedAt: "2026-12-18T00:00:00.000Z",
  }
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(Response.json(
    url.endsWith("/edit") ? { doc: initializeEdit(doc, show), revision: 1 } : { jobs: [] },
  )))
  const user = userEvent.setup()
  render(<ToastProvider><WorkflowWorkspace projectId="project" projectName="节目" show={show}
    episodes={[episode]} episode={episode} initialMessages={[]} hasEdit={false} /></ToastProvider>)
  await user.click(screen.getByRole("button", { name: "时间轴剪辑" }))

  // 模拟单条剪辑任务完成，第二条任务使用接口也支持的独立任务编号。
  function complete(id: number, toolCallId: string, name: string) {
    act(() => stream.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      id: String(id), taskType: "audio", status: "completed", toolCallId,
      createdAt: `2026-12-18T00:00:0${id}.000Z`,
      result: { candidates: [{
        kind: "audio", audioTrack: "voice", clipId: "subtitle-0-0", subtitleText: "台词原文",
        url: `https://example.test/voice-${id}.mp3`, name, sourceFrames: 30,
      }] },
    }) })))
  }

  complete(1, "first/0", "第一次配音")
  await user.click(screen.getByRole("button", { name: "打开候选" }))
  expect(await screen.findByText("第一次配音")).toBeVisible()

  await user.click(screen.getByRole("button", { name: "节目设定" }))
  complete(2, "second", "第二次配音")
  const [second, first] = screen.getAllByRole("button", { name: "打开候选" })
  await user.click(second)
  expect(await screen.findByText("第二次配音")).toBeVisible()
  expect(screen.getByRole("button", { name: "试听 / 暂停" })).toBeVisible()
  expect(screen.queryByText("第一次配音")).toBeNull()

  await user.click(first)
  expect(await screen.findByText("第一次配音")).toBeVisible()
})
