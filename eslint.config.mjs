import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  globalIgnores([
    ".next/**",
    "coverage/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    // 浏览器端禁用 crypto.randomUUID():规范里它标了 [SecureContext],只有 HTTPS
    // 和 localhost 才暴露。本地 dev 一切正常,部署到 http://<IP> 就 undefined,
    // 事件处理函数当场抛 TypeError —— 按钮「点了没反应」,服务端日志还一片干净,
    // 极难排查(2026-07-31 线上画布所有「新建节点」操作因此全挂)。用 lib/uid.ts 的 uid()。
    // 只限 components/,服务端(lib/、app/api/)跑在 Node 上没有这个限制。
    files: ["components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='crypto'][property.name='randomUUID']",
          message: "crypto.randomUUID() 仅安全上下文可用,线上 HTTP 会挂。改用 uid()(@/lib/uid)。",
        },
      ],
    },
  },
])
