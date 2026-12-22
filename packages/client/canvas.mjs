// 用户级项目接口（列出 / 查看 / 创建 / 删除项目，以及无项目查询模型能力）。
export async function projectsRequest({ baseUrl, token }, { method = "GET", projectId, body, query = {} } = {}) {
  const suffix = projectId ? "/" + encodeURIComponent(projectId) : ""
  const url = new URL("/api/v1/projects" + suffix, baseUrl)
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") url.searchParams.set(key, value)
  }
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const result = await response.json()
  if (!response.ok) {
    const exitCode = ({ 400: 2, 401: 3, 403: 3, 404: 4, 409: 5 })[response.status] ?? (response.status >= 500 ? 6 : 1)
    throw Object.assign(new Error(result.error), { result, exitCode })
  }
  return result
}

// 项目级画布客户端只向显式配置的站点发送凭证。
export async function canvasRequest({ baseUrl, token, projectId }, batch, dryRun = false, query = {}) {
  if (!projectId) {
    throw Object.assign(new Error("请先指定 projectId（可用 projects list 查看或 --project 指定）"), { exitCode: 2 })
  }
  const url = new URL("/api/v1/projects/" + encodeURIComponent(projectId) + "/canvas", baseUrl)
  const upload = batch instanceof FormData
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  if (dryRun) url.searchParams.set("dryRun", "true")
  const response = await fetch(url, {
    method: batch ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, ...(upload ? {} : { "Content-Type": "application/json" }) },
    body: upload ? batch : batch ? JSON.stringify(batch) : undefined,
  })
  const result = await response.json()
  if (!response.ok) {
    const exitCode = ({ 400: 2, 401: 3, 403: 3, 404: 4, 409: 5 })[response.status] ?? (response.status >= 500 ? 6 : 1)
    throw Object.assign(new Error(result.error), { result, exitCode })
  }
  return result
}
