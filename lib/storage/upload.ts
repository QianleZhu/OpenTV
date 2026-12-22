import { PutObjectCommand, AbortMultipartUploadCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand } from "@aws-sdk/client-s3"
import { Readable } from "stream"
import { getS3, OSS_BUCKET, publicUrl } from "./client"

export interface UploadOptions {
  contentType?: string
  // public-read: 公开可读（头像、封面等）; private: 仅通过预签名 URL 访问（知识库文档等）
  acl?: "public-read" | "private"
  metadata?: Record<string, string>
}

// 小文件上传（<= 5 MB 推荐直接用此方法）
// 返回文件的公开访问 URL（需 bucket 或对象设为 public-read）
export async function uploadBuffer(
  key: string,
  body: Buffer | Uint8Array,
  options: UploadOptions = {},
): Promise<string> {
  await getS3().send(
    new PutObjectCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
      Body: body,
      ContentType: options.contentType ?? "application/octet-stream",
      ACL: options.acl ?? "private",
      Metadata: options.metadata,
    }),
  )
  return publicUrl(key)
}

// 流式上传（大文件，分片阈值 5 MB，OSS 最大单片 5 GB）
export async function uploadStream(
  key: string,
  stream: Readable | ReadableStream<Uint8Array>,
  options: UploadOptions = {},
): Promise<string> {
  const PART_SIZE = 5 * 1024 * 1024 // 5 MB

  const target = { Bucket: OSS_BUCKET(), Key: key }
  const parts: { ETag: string; PartNumber: number }[] = []
  let uploadId: string | undefined

  // 只有超过一片才创建分片任务，小文件沿用普通上传。
  async function sendPart(body: Buffer) {
    if (!uploadId) {
      const result = await getS3().send(new CreateMultipartUploadCommand({
        ...target,
        ContentType: options.contentType ?? "application/octet-stream",
        ACL: options.acl ?? "private",
        Metadata: options.metadata,
      }))
      uploadId = result.UploadId
    }
    const PartNumber = parts.length + 1
    const { ETag } = await getS3().send(new UploadPartCommand({
      ...target, UploadId: uploadId, PartNumber, Body: body,
    }))
    parts.push({ ETag: ETag!, PartNumber })
  }

  // 复用一片内存，避免每收到一个网络块就重新拼接此前的所有字节。
  const buffer = Buffer.allocUnsafe(PART_SIZE)
  let used = 0
  const source = stream instanceof Readable ? stream : Readable.fromWeb(stream as import("node:stream/web").ReadableStream<Uint8Array>)
  try {
    for await (const chunk of source) {
      let offset = 0
      while (offset < chunk.length) {
        if (used === PART_SIZE) {
          await sendPart(buffer)
          used = 0
        }
        const length = Math.min(PART_SIZE - used, chunk.length - offset)
        buffer.set(chunk.subarray(offset, offset + length), used)
        used += length
        offset += length
      }
    }
    if (!used) throw new Error("上传文件为空")
    const tail = buffer.subarray(0, used)
    if (!uploadId) return uploadBuffer(key, tail, options)
    await sendPart(tail)
    await getS3().send(new CompleteMultipartUploadCommand({
      ...target, UploadId: uploadId, MultipartUpload: { Parts: parts },
    }))
    return publicUrl(key)
  } catch (error) {
    // 上游断流时释放已经上传的分片。
    if (uploadId) {
      await getS3().send(new AbortMultipartUploadCommand({ ...target, UploadId: uploadId })).catch(() => {})
    }
    throw error
  }
}
