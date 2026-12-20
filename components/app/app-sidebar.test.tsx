// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderToString } from "react-dom/server"
import { AppTopbar } from "./app-topbar"
import { AppSidebar } from "./app-sidebar"

const avatarUrl =
  "https://opentv.oss-cn-hangzhou.aliyuncs.com/avatars/user-1/avatar.jpg"

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace",
  // 侧边栏的退出登录按钮要用 router.push 回落地页
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

const user = { name: "theway", email: "theway@example.com", image: avatarUrl }

describe("工作区导航头像", () => {
  afterEach(cleanup)

  it("两处导航首屏使用服务端头像，水合后跟随资料刷新", () => {
    // 用同一份用户快照生成 HTML 并水合，确保首屏没有占位头像。
    const nav = <><AppSidebar user={user} /><AppTopbar user={user} /></>
    const container = document.createElement("div")
    document.body.appendChild(container)
    container.innerHTML = renderToString(nav)
    const avatars = container.querySelectorAll('img[alt="theway"]')
    expect(avatars).toHaveLength(2)
    avatars.forEach(img => expect(img).toHaveAttribute("src", avatarUrl))

    const errors = vi.spyOn(console, "error")
    const { rerender } = render(nav, { container, hydrate: true })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    screen.getAllByAltText("theway").forEach((img, i) => expect(img).toBe(avatars[i]))
    const updated = { ...user, name: "新昵称", image: avatarUrl.replace("avatar.jpg", "new.jpg") }
    rerender(<><AppSidebar user={updated} /><AppTopbar user={updated} /></>)
    const refreshed = screen.getAllByAltText("新昵称")
    expect(refreshed).toHaveLength(2)
    refreshed.forEach(img => expect(img).toHaveAttribute("src", updated.image))
  })

  it("loads public avatars directly and falls back after an image error", () => {
    render(<AppSidebar user={user} />)
    const avatar = screen.getByAltText("theway")

    expect(avatar).toHaveAttribute("src", avatarUrl)
    fireEvent.error(avatar)
    expect(new URL(avatar.getAttribute("src")!, window.location.href).pathname).toBe(
      "/placeholder-user.jpg",
    )
  })
})
