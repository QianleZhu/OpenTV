import { describe, expect, it } from "vitest"
import { emailDeliveryMode, otpSubject } from "./email"

describe("emailDeliveryMode", () => {
  it("uses Resend when an API key exists", () => {
    expect(
      emailDeliveryMode({ NODE_ENV: "production", RESEND_API_KEY: "key" }),
    ).toBe("resend")
  })

  it("allows console delivery only outside production", () => {
    expect(emailDeliveryMode({ NODE_ENV: "development" })).toBe("console")
  })

  it("rejects missing production email configuration", () => {
    expect(() => emailDeliveryMode({ NODE_ENV: "production" })).toThrow(
      "RESEND_API_KEY",
    )
  })
})

describe("otpSubject", () => {
  it("does not include the one-time code", () => {
    const subject = otpSubject("登录")

    expect(subject).toBe("Inspira 登录验证码")
    expect(subject).not.toContain("123456")
  })
})
