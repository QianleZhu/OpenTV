import { NextRequest, NextResponse } from "next/server"
import { getSessionCookie } from "better-auth/cookies"

// 登录后才能访问的区域；未登录跳 /login（带 redirect 回跳）
export function middleware(req: NextRequest) {
  const sessionCookie = getSessionCookie(req)
  if (!sessionCookie) {
    const url = new URL("/login", req.url)
    url.searchParams.set("redirect", req.nextUrl.pathname)
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: [
    "/workspace/:path*",
    "/market/:path*",
    "/billing/:path*",
    "/account/:path*",
    "/settings/:path*",
    "/projects/:path*",
  ],
}
