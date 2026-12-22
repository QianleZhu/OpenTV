// 分片上传只模拟 OSS，实际读取跨越分片边界的文件流。
import { expect, it, vi } from "vitest"
import { UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand } from "@aws-sdk/client-s3"
import { Readable } from "node:stream"
import { uploadStream } from "./upload"

const send = vi.hoisted(() => vi.fn())
vi.mock("./client", () => ({
  getS3: () => ({ send }),
  OSS_BUCKET: () => "test",
  publicUrl: () => "stored",
}))

// 上传完成后缓冲区会复用，模拟服务端在收到分片时保存字节。
it("跨多个分片的输入按原顺序上传", async () => {
  const parts: Buffer[] = []
  send.mockImplementation(async (command) => {
    if (command instanceof UploadPartCommand) parts.push(Buffer.from(command.input.Body as Buffer))
    return { UploadId: "id", ETag: "tag" }
  })
  const data = Buffer.alloc(10 * 1024 * 1024 + 17, "abcdefg")
  await uploadStream("video", new Blob([data]).stream())
  expect(parts.map((part) => part.length)).toEqual([5242880, 5242880, 17])
  expect(Buffer.concat(parts).equals(data)).toBe(true)
  expect(send).toHaveBeenLastCalledWith(expect.any(CompleteMultipartUploadCommand))
})

// 已写入的分片需要随失败的下载一起释放。
it("上传中断后取消分片任务", async () => {
  send.mockResolvedValueOnce({ UploadId: "id" }).mockRejectedValueOnce(new Error("断流"))
  await expect(uploadStream("video", Readable.from([Buffer.alloc(5242881)]))).rejects.toThrow("断流")
  expect(send).toHaveBeenLastCalledWith(expect.any(AbortMultipartUploadCommand))
})
