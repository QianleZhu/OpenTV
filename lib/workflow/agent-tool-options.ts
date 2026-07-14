// Agent 可挂载工具的「选项数据」——纯数据,不引 ai / zod / 工具实现。
// 节点声明(configFields)静态引用这里,客户端经 node-catalog 引到的也只是这份轻量数据;
// 工具的真实实现(fetch 等)在 agent-tools.ts,只在 execute 里惰性引入。
// 新增工具:这里加一项,并在 agent-tools.ts 的 AGENT_TOOLS 加对应实现(value 对齐)。

export const AGENT_TOOL_OPTIONS = [
  { value: "http_request", label: "HTTP 请求" },
  { value: "current_time", label: "当前时间" },
]
