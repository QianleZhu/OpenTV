// 项目级客户端只向显式配置的站点发送凭证。
export async function canvasRequest({ baseUrl, token, projectId }, batch, dryRun = false) {
  const url = new URL("/api/v1/projects/" + encodeURIComponent(projectId) + "/canvas", baseUrl)
  if (dryRun) url.searchParams.set("dryRun", "true")
  const response = await fetch(url, {
    method: batch ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: batch ? JSON.stringify(batch) : undefined,
  })
  const result = await response.json()
  if (!response.ok) {
    const exitCode = ({ 400: 2, 401: 3, 403: 3, 404: 4, 409: 5 })[response.status] ?? (response.status >= 500 ? 6 : 1)
    throw Object.assign(new Error(result.error), { result, exitCode })
  }
  return result
}
