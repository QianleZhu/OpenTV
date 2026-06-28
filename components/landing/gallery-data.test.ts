import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PROJECTS } from "./gallery-data"

describe("landing gallery assets", () => {
  it("uses existing public files outside protected route namespaces", () => {
    for (const project of PROJECTS) {
      expect(project.img).not.toMatch(/^\/projects(?:\/|$)/)
      expect(existsSync(join(process.cwd(), "public", project.img))).toBe(true)
    }
  })
})
