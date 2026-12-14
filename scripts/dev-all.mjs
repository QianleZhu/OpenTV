// 本地同时启动页面与任务消费者，任一退出时收回另一个进程。
import { spawn } from "node:child_process"

const children = ["dev", "worker"].map(script =>
  spawn(process.execPath, [process.env.npm_execpath, "run", script], { stdio: "inherit" }),
)
for (const child of children) child.once("exit", code => {
  for (const other of children) if (other !== child) other.kill()
  process.exitCode ??= code ?? 1
})
