/**
 * 客户端安全的 UUID v4。
 *
 * 为什么不直接用 `crypto.randomUUID()`:WebCrypto 规范给它标了 `[SecureContext]`,
 * 只有 HTTPS 页面和 localhost 才会暴露这个方法。开发时跑在 localhost(浏览器特批
 * 算安全上下文)一切正常,一旦部署到 `http://<IP>:3000`(备案通过前上不了 HTTPS),
 * `crypto.randomUUID` 就是 `undefined` —— 调用处直接抛 TypeError,事件处理函数
 * 中途挂掉,表现为「点按钮完全没反应」,而且服务端日志一片干净。
 *
 * `crypto.getRandomValues()` 没有这条限制(任何上下文都可用),所以退到它上面按
 * RFC 4122 手工拼 v4。最后一档 `Math.random()` 只为极老的浏览器兜底 —— 它不是
 * 密码学安全的,但这些 id 只用来区分画布节点,不参与任何安全判定。
 *
 * 服务端不受影响(Node 没有安全上下文概念),API 路由继续用 `node:crypto` 即可。
 */

/** 0-255 → 两位十六进制,查表比每次 toString(16).padStart 快,且避免漏补零。 */
const HEX = Array.from({ length: 256 }, (_, i) => (i + 0x100).toString(16).slice(1))

export function uid(): string {
  const c: Crypto | undefined = globalThis.crypto

  if (typeof c?.randomUUID === "function") return c.randomUUID()

  const b = new Uint8Array(16)
  if (typeof c?.getRandomValues === "function") {
    c.getRandomValues(b)
  } else {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  }

  // 版本位 = 4(第 6 字节高 4 位),变体位 = 10xx(第 8 字节高 2 位)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80

  return (
    HEX[b[0]] + HEX[b[1]] + HEX[b[2]] + HEX[b[3]] +
    "-" + HEX[b[4]] + HEX[b[5]] +
    "-" + HEX[b[6]] + HEX[b[7]] +
    "-" + HEX[b[8]] + HEX[b[9]] +
    "-" + HEX[b[10]] + HEX[b[11]] + HEX[b[12]] + HEX[b[13]] + HEX[b[14]] + HEX[b[15]]
  )
}
