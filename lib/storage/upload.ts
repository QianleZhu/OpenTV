import { PutObjectCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand } from "@aws-sdk/client-s3"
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
  stream: Readable,
  options: UploadOptions = {},
): Promise<string> {
  const PART_SIZE = 5 * 1024 * 1024 // 5 MB

  const { UploadId } = await getS3().send(
    new CreateMultipartUploadCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
      ContentType: options.contentType ?? "application/octet-stream",
      ACL: options.acl ?? "private",
      Metadata: options.metadata,
    }),
  )

  const parts: { ETag: string; PartNumber: number }[] = []
  let partNumber = 1
  let buffer = Buffer.alloc(0)

  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk as Buffer])

    while (buffer.length >= PART_SIZE) {
      const part = buffer.subarray(0, PART_SIZE)
      buffer = buffer.subarray(PART_SIZE)

      const { ETag } = await getS3().send(
        new UploadPartCommand({
          Bucket: OSS_BUCKET(),
          Key: key,
          UploadId,
          PartNumber: partNumber,
          Body: part,
        }),
      )
      parts.push({ ETag: ETag!, PartNumber: partNumber++ })
    }
  }

  // 上传最后一片（可以小于 5 MB）
  if (buffer.length > 0) {
    const { ETag } = await getS3().send(
      new UploadPartCommand({
        Bucket: OSS_BUCKET(),
        Key: key,
        UploadId,
        PartNumber: partNumber,
        Body: buffer,
      }),
    )
    parts.push({ ETag: ETag!, PartNumber: partNumber })
  }

  await getS3().send(
    new CompleteMultipartUploadCommand({
      Bucket: OSS_BUCKET(),
      Key: key,
      UploadId,
      MultipartUpload: { Parts: parts },
    }),
  )

  return publicUrl(key)
}
