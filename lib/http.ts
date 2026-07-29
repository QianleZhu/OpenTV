// API 路由的响应小工具。统一错误响应体形状(`{ error }`),替代各路由里手抄的
// `NextResponse.json({ error }, { status })` 与复制粘贴的 jsonError。
// 成功响应仍直接用 NextResponse.json(形状各异,不值得再包一层)。

import { NextResponse } from "next/server"

/// 统一的错误响应:`{ error }` + 状态码。
export function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status })
}
