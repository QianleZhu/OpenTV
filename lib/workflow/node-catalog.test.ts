import { describe, expect, it } from "vitest"
import {
  buildInitialConfig,
  canConnect,
  effectiveOptions,
  getNodeType,
  isPortType,
  isPortVisible,
  NODE_CATALOG,
  PORT_TYPES,
  resolveOutputSchema,
  resolvePortType,
  serializeCatalog,
  visiblePorts,
} from "./node-catalog"

describe("port types", () => {
  it("exposes the scalar types plus the media array types", () => {
    expect([...PORT_TYPES]).toEqual([
      "text",
      "image",
      "audio",
      "video",
      "structured",
      "image[]",
      "audio[]",
      "video[]",
    ])
  })

  it("guards unknown values", () => {
    expect(isPortType("image")).toBe(true)
    expect(isPortType("image[]")).toBe(true)
    expect(isPortType("gif")).toBe(false)
    expect(isPortType(42)).toBe(false)
  })
})

describe("canConnect", () => {
  it("accepts matching port types", () => {
    expect(canConnect("image", "image")).toBe(true)
    expect(canConnect("image[]", "image[]")).toBe(true)
  })

  it("rejects mismatched port types", () => {
    expect(canConnect("image", "video")).toBe(false)
    // 标量与数组严格区分:单张图不能直连数组端口,必须过聚合节点
    expect(canConnect("image", "image[]")).toBe(false)
    expect(canConnect("image[]", "image")).toBe(false)
  })
})

describe("port visibility (showWhen)", () => {
  const out = { name: "output", type: "structured", showWhen: { field: "jsonOutput", equals: true } } as const
  const text = { name: "text", type: "text", showWhen: { field: "jsonOutput", equals: false } } as const

  it("ports without showWhen are always visible", () => {
    expect(isPortVisible({ name: "x", type: "text" })).toBe(true)
  })

  it("boolean showWhen treats a missing field as false (default side stays visible)", () => {
    // 未显式配置 jsonOutput 时,text 端口(equals:false)应可见,output 不可见
    expect(isPortVisible(text, {})).toBe(true)
    expect(isPortVisible(out, {})).toBe(false)
  })

  it("toggles the pair as jsonOutput flips", () => {
    expect(visiblePorts([out, text], { jsonOutput: true }).map((p) => p.name)).toEqual(["output"])
    expect(visiblePorts([out, text], { jsonOutput: false }).map((p) => p.name)).toEqual(["text"])
  })

  it("agent declares mutually exclusive output ports", () => {
    const agent = getNodeType("agent")
    const jsonOn = visiblePorts(agent!.outputs, { jsonOutput: true })
    const jsonOff = visiblePorts(agent!.outputs, { jsonOutput: false })
    expect(jsonOn.map((p) => p.name)).toEqual(["output"])
    expect(jsonOff.map((p) => p.name)).toEqual(["text"])
  })
})

describe("resolveOutputSchema", () => {
  it("returns a static schema declared on the port", () => {
    const spec = getNodeType("inspiration_input")!.outputs.find((p) => p.name === "spec")!
    const schema = resolveOutputSchema(spec, {})
    expect(schema?.map((r) => r.key)).toEqual(["topic", "angle", "characters"])
  })

  it("reads a config-driven schema (agent output ← outputSchema), dropping empty keys", () => {
    const output = getNodeType("agent")!.outputs.find((p) => p.name === "output")!
    const schema = resolveOutputSchema(output, {
      outputSchema: [
        { key: "title", type: "string", description: "书名" },
        { key: "  ", type: "string", description: "空键" },
      ],
    })
    expect(schema?.map((r) => r.key)).toEqual(["title"])
  })

  it("returns null when a config-driven schema is unset/empty", () => {
    const output = getNodeType("agent")!.outputs.find((p) => p.name === "output")!
    expect(resolveOutputSchema(output, {})).toBeNull()
    expect(resolveOutputSchema(output, { outputSchema: [] })).toBeNull()
  })
})

describe("NODE_CATALOG", () => {
  it("includes the structural, functional and extension nodes", () => {
    const types = NODE_CATALOG.map((n) => n.type)
    expect(types).toContain("inspiration_input")
    expect(types).toContain("asset_image")
    expect(types).toContain("asset_audio")
    expect(types).toContain("asset_video")
    expect(types).toContain("publish")
    expect(types).toContain("generate_image")
    expect(types).toContain("interface")
    expect(types).toContain("agent")
  })

  it("uses only valid port types on every port", () => {
    for (const node of NODE_CATALOG) {
      for (const port of [...node.inputs, ...node.outputs]) {
        expect(isPortType(port.type)).toBe(true)
      }
    }
  })

  it("has unique node type ids", () => {
    const types = NODE_CATALOG.map((n) => n.type)
    expect(new Set(types).size).toBe(types.length)
  })

  it("every node carries a non-empty description", () => {
    for (const node of NODE_CATALOG) {
      expect(node.description.length).toBeGreaterThan(3)
    }
  })
})

describe("getNodeType", () => {
  it("finds a known node", () => {
    expect(getNodeType("generate_image")?.label).toBe("生图")
  })

  it("supports nodes with multiple typed outputs", () => {
    // 多类型多端口是一等公民:生视频同时输出 video(成片)和 image(首帧封面)
    const outputs = getNodeType("generate_video_frames")?.outputs ?? []
    expect(outputs.map((p) => [p.name, p.type])).toEqual([
      ["video", "video"],
      ["cover", "image"],
    ])
  })

  it("returns undefined for an unknown node", () => {
    expect(getNodeType("nope")).toBeUndefined()
  })
})

describe("serializeCatalog", () => {
  it("returns a JSON-safe snapshot of the catalog", () => {
    const serialized = serializeCatalog()
    expect(serialized).toEqual(JSON.parse(JSON.stringify(NODE_CATALOG)))
  })
})

describe("buildInitialConfig", () => {
  it("collects declared defaults", () => {
    expect(buildInitialConfig("agent")).toEqual({
      temperature: 1,
      tools: [],
      jsonOutput: false,
      maxTurns: 4,
      model: "gpt-5.1",
    })
  })

  it("asset reference nodes carry an assetRef field bound to their media kind", () => {
    const field = getNodeType("asset_image")?.configFields?.[0]
    expect(field).toMatchObject({ name: "assetId", kind: "assetRef", assetKind: "image" })
    // assetId 无默认值(必选,由用户从素材库选),故初始 config 为空
    expect(buildInitialConfig("asset_image")).toEqual({})
  })

  it("returns empty config for nodes without fields", () => {
    expect(buildInitialConfig("aggregate_image")).toEqual({})
    expect(buildInitialConfig("unknown-type")).toEqual({})
  })
})

describe("configFields", () => {
  it("every field carries a label, a valid kind, and options when select", () => {
    const kinds = [
      "text",
      "textarea",
      "number",
      "slider",
      "boolean",
      "select",
      "multiselect",
      "schemaFields",
      "assetRef",
      "contentRef",
    ]
    for (const node of NODE_CATALOG) {
      for (const field of node.configFields ?? []) {
        expect(field.label.length).toBeGreaterThan(0)
        expect(kinds).toContain(field.kind)
        if (field.kind === "select") {
          const hasStatic = (field.options?.length ?? 0) > 0
          const hasDependent =
            field.dependsOn !== undefined &&
            Object.values(field.optionsByValue ?? {}).every((o) => o.length > 0) &&
            Object.keys(field.optionsByValue ?? {}).length > 0
          expect(hasStatic || hasDependent).toBe(true)
        }
      }
    }
  })

  it("generate_image exposes size configuration", () => {
    const fields = getNodeType("generate_image")?.configFields ?? []
    expect(fields.some((f) => f.name === "size")).toBe(true)
  })

  it("generate_image exposes model selection with gpt-image-2 default", () => {
    const field = getNodeType("generate_image")?.configFields?.find(
      (f) => f.name === "model",
    )
    expect(field?.kind).toBe("select")
    expect(field?.default).toBe("gpt-image-2")
    // 暂时只保留 gpt-image-2(其余生图模型已注释)
    expect(field?.options?.map((o) => o.value)).toEqual(["gpt-image-2"])
  })

  it("script exposes model and temperature configuration", () => {
    const fields = getNodeType("script")?.configFields ?? []
    const model = fields.find((f) => f.name === "model")
    const temperature = fields.find((f) => f.name === "temperature")
    expect(model?.kind).toBe("select")
    expect(model?.default).toBe("gpt-5.1")
    expect(model?.options?.map((o) => o.value)).toContain("deepseek-v4-flash")
    expect(temperature?.kind).toBe("number")
    expect(temperature?.default).toBe(1)
  })

  it("generate_image quality options switch with the selected model", () => {
    const field = getNodeType("generate_image")?.configFields?.find(
      (f) => f.name === "quality",
    )
    expect(field?.dependsOn).toBe("model")
    const gpt = field?.optionsByValue?.["gpt-image-2"]?.map((o) => o.value)
    const gemini = field?.optionsByValue?.["nano-banana-2"]?.map(
      (o) => o.value,
    )
    const seedream = field?.optionsByValue?.["seedream-4.5"]?.map(
      (o) => o.value,
    )
    expect(gpt).toEqual(["medium", "high", "low"])
    expect(gemini).toEqual(["2K", "1K", "4K", "0.5K"])
    expect(seedream).toEqual(["2K", "4K"])
  })
})

describe("effectiveOptions", () => {
  const quality = () =>
    getNodeType("generate_image")!.configFields!.find((f) => f.name === "quality")!

  it("resolves options from the depended-on config value", () => {
    const options = effectiveOptions(quality(), { model: "seedream-4.5" })
    expect(options.map((o) => o.value)).toEqual(["2K", "4K"])
  })

  it("falls back to the first mapping when the parent value is unknown", () => {
    const options = effectiveOptions(quality(), { model: "some-new-model" })
    expect(options.length).toBeGreaterThan(0)
  })

  it("returns static options for non-dependent fields", () => {
    const model = getNodeType("generate_image")!.configFields!.find(
      (f) => f.name === "model",
    )!
    expect(effectiveOptions(model, {}).length).toBe(1) // 暂时只保留 gpt-image-2
  })
})

describe("resolvePortType", () => {
  it("returns the static type when no config override applies", () => {
    expect(resolvePortType({ name: "image", type: "image" })).toBe("image")
  })

  it("reads the type from config when typeFromConfig is set", () => {
    const spec = { name: "asset", type: "image" as const, typeFromConfig: "kind" }
    expect(resolvePortType(spec, { kind: "audio" })).toBe("audio")
  })

  it("falls back to the static type when the config value is invalid", () => {
    const spec = { name: "asset", type: "image" as const, typeFromConfig: "kind" }
    expect(resolvePortType(spec, { kind: "gif" })).toBe("image")
  })
})
