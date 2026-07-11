import { describe, expect, it } from "vitest"
import {
  buildInitialConfig,
  canConnect,
  getNodeType,
  isPortType,
  NODE_CATALOG,
  PORT_TYPES,
  resolvePortType,
  serializeCatalog,
} from "./node-catalog"

describe("port types", () => {
  it("exposes exactly the five port types", () => {
    expect([...PORT_TYPES]).toEqual([
      "text",
      "image",
      "audio",
      "video",
      "structured",
    ])
  })

  it("guards unknown values", () => {
    expect(isPortType("image")).toBe(true)
    expect(isPortType("gif")).toBe(false)
    expect(isPortType(42)).toBe(false)
  })
})

describe("canConnect", () => {
  it("accepts matching port types", () => {
    expect(canConnect("image", "image")).toBe(true)
  })

  it("rejects mismatched port types", () => {
    expect(canConnect("image", "video")).toBe(false)
  })
})

describe("NODE_CATALOG", () => {
  it("includes the structural, functional and extension nodes", () => {
    const types = NODE_CATALOG.map((n) => n.type)
    expect(types).toContain("inspiration_input")
    expect(types).toContain("asset_input")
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
    const outputs = getNodeType("generate_video")?.outputs ?? []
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
    expect(buildInitialConfig("agent")).toEqual({ temperature: 0.7 })
  })

  it("gives asset_input a default kind so its port type resolves", () => {
    expect(buildInitialConfig("asset_input")).toMatchObject({ kind: "image" })
  })

  it("returns empty config for nodes without fields", () => {
    expect(buildInitialConfig("compose")).toEqual({})
    expect(buildInitialConfig("unknown-type")).toEqual({})
  })
})

describe("configFields", () => {
  it("every field carries a label and valid kind", () => {
    const kinds = ["text", "textarea", "number", "boolean", "select", "assetRef"]
    for (const node of NODE_CATALOG) {
      for (const field of node.configFields ?? []) {
        expect(field.label.length).toBeGreaterThan(0)
        expect(kinds).toContain(field.kind)
        if (field.kind === "select") {
          expect(field.options?.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it("generate_image exposes size configuration", () => {
    const fields = getNodeType("generate_image")?.configFields ?? []
    expect(fields.some((f) => f.name === "size")).toBe(true)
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
