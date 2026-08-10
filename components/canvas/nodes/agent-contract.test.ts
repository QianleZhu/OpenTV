import { describe, expect, it } from "vitest"
import type { Node } from "@xyflow/react"
import { NODE_AGENT_CONTRACTS, contractFor, type AgentRf } from "./agent-contract"

/// 假画布句柄:记录 updateNodeData 调用
function fakeRf(node: Node) {
  const writes: Record<string, unknown>[] = []
  const rf: AgentRf = {
    getNode: (id) => (id === node.id ? node : undefined),
    getEdges: () => [],
    updateNodeData: (_id, data) => void writes.push(data),
  }
  return { rf, writes }
}

const mkNode = (type: string, data: Record<string, unknown> = {}): Node => ({
  id: "n1",
  type,
  position: { x: 0, y: 0 },
  data,
})

describe("node agent contracts", () => {
  it("按类型取契约;旧类型别名映射到统一契约", () => {
    expect(contractFor(mkNode("image"))?.label).toBe("AI 生图")
    expect(contractFor(mkNode("shotVideo"))?.label).toBe("AI 生视频")
    expect(contractFor(mkNode("assetImage"))?.label).toBe("AI 生图")
    expect(contractFor(mkNode("bogus"))).toBeUndefined()
  })

  it("每个可写类型都声明了 updateSpec(注入 system 的规范)", () => {
    for (const key of ["text", "script", "image", "video"]) {
      expect(NODE_AGENT_CONTRACTS[key].updateSpec.trim().length).toBeGreaterThan(0)
    }
  })

  it("image:枚举校验——非法画幅/画质被忽略,合法的应用", async () => {
    const node = mkNode("image")
    const { rf, writes } = fakeRf(node)
    const applied = await NODE_AGENT_CONTRACTS.image.applyUpdate({
      node,
      rf,
      projectId: "p1",
      fields: { aspectRatio: "4:3", resolution: "2K", prompt: "新提示词" },
    })
    expect(applied).toEqual(["prompt", "resolution"])
    expect(writes).toContainEqual({ prompt: "新提示词" })
    expect(writes).toContainEqual({ resolution: "2K" })
  })

  it("video:时长钳制到 4–15", async () => {
    const node = mkNode("video")
    const { rf, writes } = fakeRf(node)
    const applied = await NODE_AGENT_CONTRACTS.video.applyUpdate({
      node,
      rf,
      projectId: "p1",
      fields: { duration: 99 },
    })
    expect(applied).toEqual(["duration"])
    expect(writes).toContainEqual({ duration: 15 })
  })

  it("video(绑定分镜):把 @资产名 引用全丢的改写被拒绝,保留引用的照常写入", async () => {
    // Agent 真踩过:重写视频提示词只剩裸描述,@ 引用全丢 → 参考图静默不下发、人物跑形
    const record = {
      assets: [{ id: "a1", kind: "character", name: "打工喵", imageUrl: "https://x/cat.png" }],
      shots: [{ id: "s1", videoPrompt: "橘猫 @打工喵 坐在工位打字" }],
    }
    const origFetch = globalThis.fetch
    globalThis.fetch = (async () => ({ ok: true, json: async () => record })) as unknown as typeof fetch
    try {
      const node = mkNode("video", { scriptNodeId: "sn1", shotId: "s1" })
      const { rf } = fakeRf(node)
      await expect(
        NODE_AGENT_CONTRACTS.video.applyUpdate({
          node,
          rf,
          projectId: "p1",
          fields: { prompt: "一只成年短毛橘猫坐在固定工位,白下巴、琥珀色眼睛" },
        }),
      ).rejects.toThrow(/@打工喵/)

      const applied = await NODE_AGENT_CONTRACTS.video.applyUpdate({
        node,
        rf,
        projectId: "p1",
        fields: { prompt: "橘猫 @打工喵 缓缓抬头,注视屏幕" },
      })
      expect(applied).toEqual(["prompt"])
    } finally {
      globalThis.fetch = origFetch
    }
  })

  it("text:纯文本转 HTML 段落写入 content", async () => {
    const node = mkNode("text")
    const { rf, writes } = fakeRf(node)
    await NODE_AGENT_CONTRACTS.text.applyUpdate({
      node,
      rf,
      projectId: "p1",
      fields: { content: "第一段\n\n第二段<b>" },
    })
    expect(writes[0]).toEqual({ content: "<p>第一段</p><p>第二段&lt;b&gt;</p>" })
  })

  it("script:fields 不带 shot/asset id 时报错(错误回传 Agent 自纠)", async () => {
    const node = mkNode("script")
    const { rf } = fakeRf(node)
    await expect(
      NODE_AGENT_CONTRACTS.script.applyUpdate({ node, rf, projectId: "p1", fields: { scene: "x" } }),
    ).rejects.toThrow()
  })

  it("组壳只读:applyUpdate 直接抛错", async () => {
    const node = mkNode("shotGroup")
    const { rf } = fakeRf(node)
    expect(() => NODE_AGENT_CONTRACTS.shotGroup.applyUpdate({ node, rf, projectId: "p1", fields: {} })).toThrow()
  })
})
