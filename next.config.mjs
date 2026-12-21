const remotePatterns = [
  { protocol: "https", hostname: "lh3.googleusercontent.com", pathname: "/**" },
  { protocol: "https", hostname: "avatars.githubusercontent.com", pathname: "/**" },
]

function addRemotePattern(rawUrl) {
  if (!rawUrl) return
  try {
    const url = new URL(rawUrl)
    remotePatterns.push({
      protocol: url.protocol.replace(":", ""),
      hostname: url.hostname,
      port: url.port,
      pathname: `${url.pathname.replace(/\/$/, "")}/**`,
    })
  } catch {
    // Invalid storage configuration is reported by the storage client at runtime.
  }
}

addRemotePattern(process.env.OSS_CDN_URL)
if (process.env.OSS_BUCKET) {
  const region = process.env.OSS_REGION ?? "oss-cn-hangzhou"
  addRemotePattern(`https://${process.env.OSS_BUCKET}.${region}.aliyuncs.com`)
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { remotePatterns },
  // Node-only / 含原生二进制的依赖,交给 Node 运行时直接 require,别让打包器处理:
  // - Remotion 渲染;- ffmpeg-static(用 __dirname 定位二进制,打包后会变成虚拟 /ROOT/ 路径)
  serverExternalPackages: ["@earendil-works/pi-agent-core", "@earendil-works/pi-ai", "bullmq", "@remotion/bundler", "@remotion/renderer", "ffmpeg-static"],
}

export default nextConfig
