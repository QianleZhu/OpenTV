import { describe, expect, it } from "vitest"
import {
  buildProjectSlugCandidates,
  createProjectSchema,
  createProjectWithUniqueSlug,
  pickCover,
  PRESET_COVERS,
  toProjectStatus,
  type ProjectCreationDatabase,
} from "./index"
import { formatRelativeTime } from "@/lib/utils"

describe("createProjectSchema", () => {
  it("trims and accepts a valid payload", () => {
    const parsed = createProjectSchema.parse({
      name: "  三国 · 第一人称  ",
      topic: "  以历史人物的第一视角。 ",
    })
    expect(parsed.name).toBe("三国 · 第一人称")
    expect(parsed.topic).toBe("以历史人物的第一视角。")
  })

  it("allows omitting topic", () => {
    expect(createProjectSchema.parse({ name: "深海" }).topic).toBeUndefined()
  })

  it.each([
    { name: "" },
    { name: "   " },
    { name: "x".repeat(61) },
    { name: "ok", topic: "x".repeat(201) },
  ])("rejects invalid payload %#", (payload) => {
    expect(() => createProjectSchema.parse(payload)).toThrow()
  })
})

describe("buildProjectSlugCandidates", () => {
  it("slugifies a latin name", () => {
    const [first] = buildProjectSlugCandidates("My AI Show", "user123")
    expect(first).toBe("my-ai-show")
  })

  it("falls back to a user-derived slug for a pure-CJK name", () => {
    const candidates = buildProjectSlugCandidates("三国第一人称", "user123")
    expect(candidates[0]).toMatch(/^p-/)
  })

  it("returns deduped, non-empty candidates", () => {
    const candidates = buildProjectSlugCandidates("My Show", "user123")
    expect(candidates.length).toBeGreaterThan(1)
    expect(new Set(candidates).size).toBe(candidates.length)
    for (const c of candidates) expect(c).not.toBe("")
  })
})

describe("pickCover", () => {
  it("returns a cover from the preset pool", () => {
    expect(PRESET_COVERS).toContain(pickCover())
  })
})

describe("toProjectStatus", () => {
  it("keeps known statuses and defaults unknown to draft", () => {
    expect(toProjectStatus("active")).toBe("active")
    expect(toProjectStatus("weird")).toBe("draft")
  })
})

describe("formatRelativeTime", () => {
  const now = new Date("2026-07-11T12:00:00")

  it.each([
    [new Date("2026-07-11T11:59:40"), "刚刚"],
    [new Date("2026-07-11T11:30:00"), "30 分钟前"],
    [new Date("2026-07-11T09:00:00"), "3 小时前"],
    [new Date("2026-07-09T12:00:00"), "2 天前"],
    [new Date("2026-06-25T12:00:00"), "2 周前"],
    [new Date("2026-01-01T12:00:00"), "2026-01-01"],
  ])("formats %s as %s", (date, expected) => {
    expect(formatRelativeTime(date, now)).toBe(expected)
  })
})

function slugConflictError(): Error & { code: string; meta: unknown } {
  return Object.assign(new Error("unique constraint"), {
    code: "P2002",
    meta: { target: ["organizationId", "slug"] },
  })
}

function fakeDatabase(takenSlugs: string[]): ProjectCreationDatabase {
  return {
    project: {
      async create(args) {
        const data = (args as { data: { slug: string } }).data
        if (takenSlugs.includes(data.slug)) throw slugConflictError()
        return { id: "proj-1", name: "x", slug: data.slug }
      },
    },
  }
}

describe("createProjectWithUniqueSlug", () => {
  const data = {
    organizationId: "org-1",
    name: "My Show",
    topic: undefined as string | undefined,
    cover: PRESET_COVERS[0],
    createdById: "user123",
    kind: "canvas" as const,
  }

  it("creates with the first free slug", async () => {
    const project = await createProjectWithUniqueSlug(
      data,
      ["my-show", "my-show-2"],
      fakeDatabase([]),
    )
    expect(project.slug).toBe("my-show")
  })

  it("retries the next candidate on slug conflict", async () => {
    const project = await createProjectWithUniqueSlug(
      data,
      ["my-show", "my-show-2"],
      fakeDatabase(["my-show"]),
    )
    expect(project.slug).toBe("my-show-2")
  })

  it("throws when every candidate conflicts", async () => {
    await expect(
      createProjectWithUniqueSlug(
        data,
        ["my-show"],
        fakeDatabase(["my-show"]),
      ),
    ).rejects.toThrow()
  })

  it("rethrows non-conflict errors untouched", async () => {
    const database: ProjectCreationDatabase = {
      project: {
        async create() {
          throw new Error("connection lost")
        },
      },
    }
    await expect(
      createProjectWithUniqueSlug(data, ["my-show"], database),
    ).rejects.toThrow("connection lost")
  })
})
