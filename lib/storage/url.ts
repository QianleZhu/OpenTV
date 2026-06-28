export const OSS_BUCKET = () => {
  const bucket = process.env.OSS_BUCKET
  if (!bucket) throw new Error("[storage] 缺少 OSS_BUCKET 环境变量")
  return bucket
}

export function publicUrl(key: string) {
  const cdn = process.env.OSS_CDN_URL
  if (cdn) return `${cdn.replace(/\/$/, "")}/${key}`
  const region = process.env.OSS_REGION ?? "oss-cn-hangzhou"
  return `https://${OSS_BUCKET()}.${region}.aliyuncs.com/${key}`
}
