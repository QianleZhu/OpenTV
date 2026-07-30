import { DeleteObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3"
import { getS3, OSS_BUCKET } from "./client"

// 删除单个文件
export async function deleteFile(key: string): Promise<void> {
  await getS3().send(
    new DeleteObjectCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
    }),
  )
}

// 批量删除（OSS S3 兼容接口最多 1000 个/次）
export async function deleteFiles(keys: string[]): Promise<void> {
  if (keys.length === 0) return

  const BATCH = 1000
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH)
    await getS3().send(
      new DeleteObjectsCommand({
        Bucket: OSS_BUCKET(),
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true, // 只返回失败的，减少响应体积
        },
      }),
    )
  }
}
