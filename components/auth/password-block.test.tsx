// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ToastProvider } from "@/components/ui/toast"
import { PasswordBlock } from "./password-block"

const { changePassword, requestPasswordReset, resetPassword, push } = vi.hoisted(
  () => ({
    changePassword: vi.fn(),
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
    push: vi.fn(),
  }),
)

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    changePassword,
    emailOtp: { requestPasswordReset, resetPassword },
  },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}))

function renderPasswordBlock(email = "alice@example.com") {
  return render(
    <ToastProvider>
      <PasswordBlock email={email} />
    </ToastProvider>,
  )
}

describe("PasswordBlock", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    changePassword.mockResolvedValue({ data: { token: null }, error: null })
    requestPasswordReset.mockResolvedValue({
      data: { success: true },
      error: null,
    })
    resetPassword.mockResolvedValue({ data: { success: true }, error: null })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("changes an existing password and revokes other sessions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ hasPassword: true }), { status: 200 }),
      ),
    )
    const user = userEvent.setup()
    renderPasswordBlock()

    await user.click(await screen.findByRole("button", { name: "修改密码" }))
    await user.type(screen.getByLabelText("当前密码"), "old-password")
    await user.type(screen.getByLabelText("新密码"), "new-password")
    await user.type(screen.getByLabelText("确认新密码"), "new-password")
    await user.click(screen.getByRole("button", { name: "更新密码" }))

    await waitFor(() =>
      expect(changePassword).toHaveBeenCalledWith({
        currentPassword: "old-password",
        newPassword: "new-password",
        revokeOtherSessions: true,
      }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent("密码已更新")
  })

  it("does not submit mismatched passwords", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ hasPassword: true }), { status: 200 }),
      ),
    )
    const user = userEvent.setup()
    renderPasswordBlock()

    await user.click(await screen.findByRole("button", { name: "修改密码" }))
    await user.type(screen.getByLabelText("当前密码"), "old-password")
    await user.type(screen.getByLabelText("新密码"), "new-password")
    await user.type(screen.getByLabelText("确认新密码"), "other-password")
    await user.click(screen.getByRole("button", { name: "更新密码" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "两次输入的密码不一致",
    )
    expect(changePassword).not.toHaveBeenCalled()
  })

  it("recovers when the password request throws a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ hasPassword: true }), { status: 200 }),
      ),
    )
    changePassword.mockRejectedValueOnce(new Error("network unavailable"))
    const user = userEvent.setup()
    renderPasswordBlock()

    await user.click(await screen.findByRole("button", { name: "修改密码" }))
    await user.type(screen.getByLabelText("当前密码"), "old-password")
    await user.type(screen.getByLabelText("新密码"), "new-password")
    await user.type(screen.getByLabelText("确认新密码"), "new-password")
    await user.click(screen.getByRole("button", { name: "更新密码" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("网络错误")
    expect(screen.getByRole("button", { name: "更新密码" })).toBeEnabled()
  })

  it("sets a password through email OTP for a social-only account", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ hasPassword: false }), { status: 200 }),
      ),
    )
    const user = userEvent.setup()
    renderPasswordBlock()

    await user.click(await screen.findByRole("button", { name: "设置密码" }))
    await waitFor(() =>
      expect(requestPasswordReset).toHaveBeenCalledWith({
        email: "alice@example.com",
      }),
    )
    await user.type(screen.getByLabelText("邮箱验证码"), "123456")
    await user.type(screen.getByLabelText("新密码"), "new-password")
    await user.type(screen.getByLabelText("确认新密码"), "new-password")
    await user.click(screen.getByRole("button", { name: "确认设置" }))

    await waitFor(() =>
      expect(resetPassword).toHaveBeenCalledWith({
        email: "alice@example.com",
        otp: "123456",
        password: "new-password",
      }),
    )
    expect(push).toHaveBeenCalledWith("/login")
  })
})
