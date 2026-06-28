import { getSessionCookie } from "better-auth/cookies"
import { type NextRequest, NextResponse } from "next/server"

// Cookie presence enables a fast redirect; protected layouts validate the session itself.
export function proxy(request: NextRequest) {
  const sessionCookie = getSessionCookie(request)
  if (!sessionCookie) {
    const url = new URL("/login", request.url)
    url.searchParams.set(
      "redirect",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    )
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
