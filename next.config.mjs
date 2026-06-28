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
}

export default nextConfig
