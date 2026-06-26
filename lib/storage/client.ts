import { S3Client } from "@aws-sdk/client-s3"

// 阿里云 OSS S3 兼容端点格式：https://oss-<region>.aliyuncs.com
// OSS_ENDPOINT 可以带或不带 https:// 协议头，这里统一处理
function getEndpoint() {
  const raw = process.env.OSS_ENDPOINT
  if (raw) {
    return raw.startsWith("http://") || raw.startsWith("https://")
      ? raw
      : `https://${raw}`
  }
  const region = process.env.OSS_REGION
  if (!region) throw new Error("[storage] 缺少 OSS_REGION 或 OSS_ENDPOINT 环境变量")
  return `https://${region}.aliyuncs.com`
}

// 单例 —— 复用连接，避免 Next.js 热重载重复创建
const globalForS3 = globalThis as unknown as { s3?: S3Client }

export const s3 = globalForS3.s3 ?? new S3Client({
  region: process.env.OSS_REGION ?? "oss-cn-hangzhou",
  endpoint: getEndpoint(),
  credentials: {
    accessKeyId: process.env.OSS_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.OSS_ACCESS_KEY_SECRET ?? "",
  },
  // 阿里云 OSS 用 virtual-hosted 模式：<bucket>.oss-cn-hangzhou.aliyuncs.com
  forcePathStyle: false,
})

if (process.env.NODE_ENV !== "production") globalForS3.s3 = s3

export const OSS_BUCKET = () => {
  const b = process.env.OSS_BUCKET
  if (!b) throw new Error("[storage] 缺少 OSS_BUCKET 环境变量")
  return b
}

// 拼接文件公开访问 URL（走 CDN 或默认 OSS 外网域名）
export function publicUrl(key: string) {
  const cdn = process.env.OSS_CDN_URL
  if (cdn) return `${cdn.replace(/\/$/, "")}/${key}`
  const region = process.env.OSS_REGION ?? "oss-cn-hangzhou"
  const bucket = OSS_BUCKET()
  return `https://${bucket}.${region}.aliyuncs.com/${key}`
}
