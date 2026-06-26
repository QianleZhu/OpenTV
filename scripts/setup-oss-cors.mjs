// 一次性脚本：为阿里云 OSS Bucket 配置 CORS 规则，允许前端直传。
// 用法：node scripts/setup-oss-cors.mjs
//
// 需要先在 .env 里配好 OSS_* 变量，脚本会自动读取。

import { readFileSync } from "fs"
import { resolve } from "path"
import { S3Client, PutBucketCorsCommand, GetBucketCorsCommand } from "@aws-sdk/client-s3"

// ── 手动读取 .env（不依赖 dotenv）──────────────────────────────────────────
const envPath = resolve(process.cwd(), ".env")
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)\s*=\s*"?([^"#\n]*)"?\s*$/)
  if (m) process.env[m[1]] = m[2].trim()
}

// ── 构造 S3 客户端 ─────────────────────────────────────────────────────────
const raw = process.env.OSS_ENDPOINT ?? `${process.env.OSS_REGION}.aliyuncs.com`
const endpoint = raw.startsWith("http") ? raw : `https://${raw}`

const s3 = new S3Client({
  region: process.env.OSS_REGION ?? "oss-cn-hangzhou",
  endpoint,
  credentials: {
    accessKeyId: process.env.OSS_ACCESS_KEY_ID,
    secretAccessKey: process.env.OSS_ACCESS_KEY_SECRET,
  },
  forcePathStyle: false,
})

const Bucket = process.env.OSS_BUCKET
if (!Bucket) { console.error("❌ 缺少 OSS_BUCKET"); process.exit(1) }

// ── CORS 规则 ──────────────────────────────────────────────────────────────
// AllowedOrigins: 开发环境 + 生产域名（部署后把你的域名加进来）
const corsRules = [
  {
    AllowedOrigins: [
      "http://localhost:3000",
      "https://localhost:3000",
      // "https://yourdomain.com",  // 生产域名部署后取消注释
    ],
    AllowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag", "x-oss-request-id"],
    MaxAgeSeconds: 3600,
  },
]

// ── 应用配置 ───────────────────────────────────────────────────────────────
console.log(`\n配置 CORS → Bucket: ${Bucket}  Endpoint: ${endpoint}\n`)

try {
  await s3.send(new PutBucketCorsCommand({
    Bucket,
    CORSConfiguration: { CORSRules: corsRules },
  }))
  console.log("✓ CORS 规则已写入")

  // 回读验证
  const { CORSRules } = await s3.send(new GetBucketCorsCommand({ Bucket }))
  console.log("\n当前 CORS 规则：")
  console.dir(CORSRules, { depth: null })
} catch (err) {
  console.error("❌ 配置失败：", err.message)
  process.exit(1)
}
