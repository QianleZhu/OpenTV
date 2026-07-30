import { S3Client } from "@aws-sdk/client-s3"

export { OSS_BUCKET, publicUrl } from "./url"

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

/// 懒构造:模块加载时【不】读 OSS 配置。`next build` 会 import 每个 route 模块去收集
/// 路由信息,而构建机(Docker/CI)上通常没有 OSS 环境变量——在模块顶层 throw 会直接
/// 让构建失败。改成第一次真正上传时才构造,缺配置就在那时报错。
export function getS3(): S3Client {
  globalForS3.s3 ??= new S3Client({
    region: process.env.OSS_REGION ?? "oss-cn-hangzhou",
    endpoint: getEndpoint(),
    credentials: {
      accessKeyId: process.env.OSS_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.OSS_ACCESS_KEY_SECRET ?? "",
    },
    // 阿里云 OSS 用 virtual-hosted 模式：<bucket>.oss-cn-hangzhou.aliyuncs.com
    forcePathStyle: false,
  })
  return globalForS3.s3
}
