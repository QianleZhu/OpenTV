import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { verifyAccessToken } from "@/lib/canvas/access-token"
import { createCanvasMcpServer } from "@/lib/canvas/mcp-server"

// 无状态 Streamable HTTP MCP 入口：支持用户级令牌（无需预先配置 projectId）和旧版单项目令牌。
export async function POST(request: Request) {
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response

  const server = createCanvasMcpServer(auth.ctx)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await server.close()
  }
}

function methodNotAllowed() {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "无状态 MCP 仅支持 POST 请求" }, id: null },
    { status: 405, headers: { Allow: "POST" } },
  )
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE }
