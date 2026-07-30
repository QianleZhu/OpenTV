// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AppSidebar } from "./app-sidebar"

const avatarUrl =
  "https://opentv.oss-cn-hangzhou.aliyuncs.com/avatars/user-1/avatar.jpg"

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace",
  // 侧边栏的退出登录按钮要用 router.push 回落地页
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

vi.mock("@/lib/auth-client", () => ({
  useSession: () => ({
    data: {
      session: {
        id: "session-1",
        token: "session-token",
        userId: "user-1",
        expiresAt: new Date("2026-07-01"),
        createdAt: new Date("2026-06-28"),
        updatedAt: new Date("2026-06-28"),
      },
      user: {
        id: "user-1",
        name: "theway",
        email: "theway@example.com",
        emailVerified: true,
        image: avatarUrl,
        createdAt: new Date("2026-06-28"),
        updatedAt: new Date("2026-06-28"),
      },
    },
    isPending: false,
    isRefetching: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

describe("AppSidebar avatar", () => {
  afterEach(cleanup)

  it("loads public avatars directly and falls back after an image error", () => {
    render(<AppSidebar />)
    const avatar = screen.getByAltText("theway")

    expect(avatar).toHaveAttribute("src", avatarUrl)
    fireEvent.error(avatar)
    expect(new URL(avatar.getAttribute("src")!, window.location.href).pathname).toBe(
      "/placeholder-user.jpg",
    )
  })
})
