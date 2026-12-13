import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { getS3, OSS_BUCKET } from "./client"

// 前端直传 OSS 的预签名 PUT URL（绕过服务端，减少带宽和延迟）
// 前端直接 fetch(url, { method: 'PUT', body: file }) 即可上传
export async function getPresignedUploadUrl(
  key: string,
  options: {
    contentType?: string
    expiresIn?: number // 秒，默认 15 分钟
    acl?: "public-read" | "private"
  } = {},
): Promise<string> {
  return getSignedUrl(
    getS3(),
    new PutObjectCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
      ContentType: options.contentType,
      ACL: options.acl ?? "private",
    }),
    { expiresIn: options.expiresIn ?? 900 },
  )
}

// 私有文件临时下载 URL，可为导出的成片指定浏览器下载文件名。
export async function getPresignedDownloadUrl(
  key: string,
  expiresIn = 3600, // 默认 1 小时
  disposition?: string,
): Promise<string> {
  return getSignedUrl(
    getS3(),
    new GetObjectCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
      ResponseContentDisposition: disposition,
    }),
    { expiresIn },
  )
}
