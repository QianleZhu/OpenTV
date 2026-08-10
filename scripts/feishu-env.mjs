#!/usr/bin/env node
// 飞书多维表格 ⇄ .env 同步。
//
// 为什么:改一次线上配置不用再 ssh 登服务器改 .env。表格是唯一事实来源,
// 服务器上只放三行飞书凭证(.feishu.env),部署前 `npm run env:pull` 生成 .env。
//
//   npm run env:pull            # 表格 → 看差异(不落盘,值打码)
//   npm run env:pull -- --write # 表格 → 写 .env(先备份成 .env.bak)
//   npm run env:push            # 本地 .env → 表格(新键新增、旧键覆盖)
//   npm run env:push -- --dry   # 只看会改什么
//
// 表格只管**线上**配置(第一列 key、第二列 value)。本地开发用本地的 .env,
// 两者互不干涉——所以本地的值和表格里的不一样是正常的,见下面 ENV_SPECIFIC_KEYS。
//
// 安全前提:表格里都是生产密钥,它的可见范围就是密钥的可见范围——别开组织内可见/链接分享。
// FEISHU_* 自身不进表格,也不会被 pull 覆盖掉。
//
// 凭证来源(按顺序找,先命中先用):进程环境变量 → .feishu.env → .env
//   FEISHU_APP_ID / FEISHU_APP_SECRET      自建应用凭证(需要多维表格读写 + 云文档权限)
//   FEISHU_ENV_WIKI_URL                    知识库表格链接(或 FEISHU_ENV_NODE_TOKEN)
//   可选 FEISHU_ENV_APP_TOKEN + FEISHU_ENV_TABLE_ID   直接指定,跳过 wiki 解析
//   可选 FEISHU_API_BASE                   默认 https://open.feishu.cn(Lark 国际版换 open.larksuite.com)

import { readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const ENV_PATH = path.join(ROOT, ".env")

/// 缺了这几项,应用要么起不来、要么起来了也用不了。表格是唯一事实来源,
/// 也就意味着「表格里少填一行」= 线上挂掉——所以写盘前拦一道。
/// (真实教训:表格一度比服务器 .env 少 4 项,其中 POSTGRES_PASSWORD 一丢,
///  compose 会退回默认密码,应用直接连不上库。)
/// 这几项本地和线上**本来就该不同**:本地是 localhost,线上是公网地址/容器网络。
/// push 默认跳过它们——否则本地跑一次 env:push 就会把线上地址覆盖成 localhost,
/// 线上登录立刻报 Invalid origin。真要改线上的这几项,去表格里直接改,或加 --force。
const ENV_SPECIFIC_KEYS = ["BETTER_AUTH_URL", "DATABASE_URL", "REDIS_URL"]

const REQUIRED_KEYS = [
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "POSTGRES_PASSWORD",
  "INVITE_CODES",
  "OSS_ACCESS_KEY_ID",
  "OSS_ACCESS_KEY_SECRET",
  "OSS_BUCKET",
  "RESEND_API_KEY",
]
const BOOTSTRAP_PATH = path.join(ROOT, ".feishu.env")
/// FEISHU_* 是「读表格用的自举凭证」,不属于业务配置:不推上去、pull 时也保留本地的
const BOOTSTRAP_PREFIX = "FEISHU_"

const args = process.argv.slice(2)
const mode = args.find((a) => !a.startsWith("-")) ?? "pull"
const flag = (name) => args.includes(`--${name}`)

// ───────────────────────── dotenv 解析 / 序列化 ─────────────────────────

/// 极简 dotenv 解析:KEY=VALUE,支持单双引号包裹与 # 注释。够用,不引依赖。
function parseEnv(text) {
  const out = new Map()
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq < 1) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = line.slice(eq + 1).trim()
    // 先摘行尾注释(引号内的 # 不算),再剥引号——顺序反了会漏掉
    // `KEY="值"   # 注释` 这种写法:那样引号会被当成值的一部分推上去(踩过)
    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0]
      const close = value.indexOf(quote, 1)
      value = close > 0 ? value.slice(1, close) : value.slice(1)
    } else {
      const hash = value.indexOf("#")
      if (hash >= 0) value = value.slice(0, hash).trim()
    }
    out.set(key, value)
  }
  return out
}

function readEnvFile(file) {
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : new Map()
}

/// 写出 KEY="value";转义反斜杠和双引号,值里换行也不会把文件写坏
function serializeEnv(entries) {
  const lines = [
    "# 本文件由 scripts/feishu-env.mjs 从飞书表格生成,手工改动会在下次 pull 时被覆盖。",
    "# 要改配置请改表格:FEISHU_ENV_WIKI_URL 指向的那张多维表格。",
    "",
  ]
  for (const [key, value] of entries) {
    const escaped = String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")
    lines.push(`${key}="${escaped}"`)
  }
  return lines.join("\n") + "\n"
}

/// 日志里一律打码,别把密钥打进 CI 日志
function mask(value) {
  const s = String(value ?? "")
  if (!s) return "(空)"
  if (s.length <= 8) return `${s.slice(0, 2)}***(${s.length})`
  return `${s.slice(0, 3)}***${s.slice(-2)}(${s.length})`
}

// ───────────────────────── 配置来源 ─────────────────────────

function resolveConfig() {
  const layers = [readEnvFile(ENV_PATH), readEnvFile(BOOTSTRAP_PATH)]
  /// 顺带记住 appId 是从哪儿来的 —— 403 的时候要把它说出来,
  /// 否则「shell 里有个同名变量」这种事完全看不出来
  let credentialSource = "(未知)"
  const get = (key) => {
    if (process.env[key]) {
      if (key === "FEISHU_APP_ID") credentialSource = "shell 环境变量"
      return process.env[key]
    }
    for (const [i, layer] of layers.entries()) {
      if (layer.get(key)) {
        if (key === "FEISHU_APP_ID") credentialSource = i === 0 ? ".env" : ".feishu.env"
        return layer.get(key)
      }
    }
    return undefined
  }
  const appId = get("FEISHU_APP_ID")
  const appSecret = get("FEISHU_APP_SECRET")
  if (!appId || !appSecret) {
    die(
      `缺少飞书应用凭证。在 ${path.relative(ROOT, BOOTSTRAP_PATH)} 里写:\n` +
        `  FEISHU_APP_ID=cli_xxx\n  FEISHU_APP_SECRET=xxx\n  FEISHU_ENV_WIKI_URL=https://xxx.feishu.cn/wiki/xxx`,
    )
  }
  return {
    appId,
    appSecret,
    credentialSource,
    apiBase: (get("FEISHU_API_BASE") ?? "https://open.feishu.cn").replace(/\/$/, ""),
    wikiUrl: get("FEISHU_ENV_WIKI_URL"),
    nodeToken: get("FEISHU_ENV_NODE_TOKEN"),
    appToken: get("FEISHU_ENV_APP_TOKEN"),
    tableId: get("FEISHU_ENV_TABLE_ID"),
  }
}

function die(message) {
  console.error(`\n✖ ${message}\n`)
  process.exit(1)
}

// ───────────────────────── 飞书 API ─────────────────────────

/// optional: true 时失败返回 null 而不是退出——用于「能问就问、问不到走兜底」的探测型调用
async function call(cfg, method, apiPath, { body, token, query, optional } = {}) {
  const url = new URL(cfg.apiBase + apiPath)
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
  }
  const res = await fetch(url, {
    method,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || (json.code !== undefined && json.code !== 0)) {
    if (optional) return null
    const hint =
      json.code === 91403 || json.code === 1254302 || res.status === 403
        ? `\n  用的应用:${cfg.appId}(凭证来自 ${cfg.credentialSource})` +
          "\n  提示 ①:**先确认这是你以为的那个应用**。process.env 的优先级高于配置文件 ——" +
          "\n         shell 里 export 过 FEISHU_APP_ID 的话,它会静默压过 .feishu.env," +
          "\n         于是拿另一个没权限的应用去请求,报错却长得像「没加协作者」(踩过)。" +
          "\n         排除办法:env -u FEISHU_APP_ID -u FEISHU_APP_SECRET npm run env:pull" +
          "\n  提示 ②:确认是同一个应用之后,再检查它有没有被加进这张表的协作者" +
          "\n         (飞书里打开表格 → 右上「···」→ 添加文档应用),以及权限有没有发布。"
        : ""
    die(`飞书 API ${method} ${apiPath} 失败:code=${json.code} msg=${json.msg || res.status}${hint}`)
  }
  return json.data
}

async function tenantToken(cfg) {
  const res = await fetch(`${cfg.apiBase}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret }),
  })
  const json = await res.json().catch(() => ({}))
  if (json.code !== 0 || !json.tenant_access_token) {
    die(`取 tenant_access_token 失败:code=${json.code} msg=${json.msg}`)
  }
  return json.tenant_access_token
}

/// wiki 链接 → 多维表格的 app_token。知识库里的表格,URL 上的 token 是「节点」而不是表格本身。
async function resolveTable(cfg, token) {
  if (cfg.appToken && cfg.tableId) return { appToken: cfg.appToken, tableId: cfg.tableId }

  let appToken = cfg.appToken
  if (!appToken) {
    const nodeToken =
      cfg.nodeToken ??
      (cfg.wikiUrl ? (cfg.wikiUrl.match(/\/(?:wiki|base)\/([A-Za-z0-9]+)/) ?? [])[1] : undefined)
    if (!nodeToken) die("没找到表格位置:配 FEISHU_ENV_WIKI_URL(表格链接)或 FEISHU_ENV_APP_TOKEN")

    // 知识库里的表格要先把「节点 token」换成「表格 app_token」。
    // 但这一步只是锦上添花:应用没有 wiki 权限、或链接本身就是 /base/<app_token> 时,
    // 直接拿 URL 上的 token 当 app_token 试——多数情况下 bitable 接口能认。
    const node = await call(cfg, "GET", "/open-apis/wiki/v2/spaces/get_node", {
      token,
      optional: true,
      query: { token: nodeToken, obj_type: "wiki" },
    })
    const objType = node?.node?.obj_type
    if (node && objType && objType !== "bitable") {
      die(
        `这个链接是「${objType}」不是多维表格。请在飞书里新建一个【多维表格】(不是文档里插的普通表格),` +
          `两列:第一列 key、第二列 value,再把它的链接填进 FEISHU_ENV_WIKI_URL。`,
      )
    }
    appToken = node?.node?.obj_token ?? nodeToken
  }

  const tables = await call(cfg, "GET", `/open-apis/bitable/v1/apps/${appToken}/tables`, {
    token,
    query: { page_size: 100 },
  })
  const first = tables.items?.[0]
  if (!first) die("这张多维表格里没有数据表")
  return { appToken, tableId: cfg.tableId ?? first.table_id, tableName: first.name }
}

/// 前两列即 key / value —— 按表格里的列顺序,不依赖列名叫什么。
async function resolveFields(cfg, token, appToken, tableId) {
  const fields = await call(
    cfg,
    "GET",
    `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields`,
    { token, query: { page_size: 100 } },
  )
  const names = (fields.items ?? []).map((f) => f.field_name)
  if (names.length < 2) die(`表格至少要两列(现在只有 ${names.length} 列):第一列 key,第二列 value`)
  return { keyField: names[0], valueField: names[1] }
}

/// 单元格可能是字符串、数字,也可能是富文本片段数组,统一拍平成字符串
function cellToString(cell) {
  if (cell === null || cell === undefined) return ""
  if (typeof cell === "string") return cell
  if (typeof cell === "number" || typeof cell === "boolean") return String(cell)
  if (Array.isArray(cell)) return cell.map(cellToString).join("")
  if (typeof cell === "object") return cellToString(cell.text ?? cell.value ?? "")
  return ""
}

async function listRecords(cfg, token, appToken, tableId) {
  const items = []
  let pageToken
  do {
    const data = await call(
      cfg,
      "POST",
      `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records/search`,
      { token, query: { page_size: 500, page_token: pageToken }, body: {} },
    )
    items.push(...(data.items ?? []))
    pageToken = data.has_more ? data.page_token : undefined
  } while (pageToken)
  return items
}

// ───────────────────────── pull:表格 → .env ─────────────────────────

async function pull(cfg) {
  const token = await tenantToken(cfg)
  const { appToken, tableId, tableName } = await resolveTable(cfg, token)
  const { keyField, valueField } = await resolveFields(cfg, token, appToken, tableId)
  const records = await listRecords(cfg, token, appToken, tableId)

  const remote = new Map()
  for (const record of records) {
    const key = cellToString(record.fields?.[keyField]).trim()
    if (!key || key.startsWith("#")) continue
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      console.warn(`  ⚠ 跳过不合法的键名:${JSON.stringify(key)}`)
      continue
    }
    if (key.startsWith(BOOTSTRAP_PREFIX)) continue // 自举凭证不从表格取
    remote.set(key, cellToString(record.fields?.[valueField]))
  }
  if (remote.size === 0) die("表格里没读到任何配置(检查第一列是不是 key、有没有填数据)")

  // 表格是唯一事实来源 = 表格写漏一行就等于线上少一项配置。写盘前拦住。
  const missing = REQUIRED_KEYS.filter((k) => !remote.has(k) || !remote.get(k).trim())
  if (missing.length > 0) {
    die(
      `表格里缺少必填项(或值为空):${missing.join("、")}\n` +
        `  这些缺了应用起不来。先去表格补上再拉取——现有的 .env 没有被动过。`,
    )
  }

  const local = readEnvFile(ENV_PATH)
  // 保留本地的 FEISHU_*(它们是读表格用的凭证,不该被表格内容冲掉)
  const preserved = [...local].filter(([k]) => k.startsWith(BOOTSTRAP_PREFIX))

  console.log(`\n表格:${tableName ?? tableId}(${remote.size} 项配置)\n`)
  let changes = 0
  for (const [key, value] of remote) {
    if (!local.has(key)) {
      console.log(`  + ${key} = ${mask(value)}`)
      changes++
    } else if (local.get(key) !== value) {
      console.log(`  ~ ${key} : ${mask(local.get(key))} → ${mask(value)}`)
      changes++
    }
  }
  for (const [key] of local) {
    if (!remote.has(key) && !key.startsWith(BOOTSTRAP_PREFIX)) {
      console.log(`  - ${key}(表格里没有,写入后会消失)`)
      changes++
    }
  }
  if (changes === 0) console.log("  (与本地 .env 完全一致)")

  if (!flag("write")) {
    console.log(`\n以上仅为预览。确认无误后加 --write 落盘。\n`)
    return
  }
  if (existsSync(ENV_PATH)) {
    copyFileSync(ENV_PATH, `${ENV_PATH}.bak`)
    console.log(`\n已备份原文件 → .env.bak`)
  }
  writeFileSync(ENV_PATH, serializeEnv([...remote, ...preserved]), "utf8")
  console.log(`✓ 已写入 .env(${remote.size} 项 + 保留 ${preserved.length} 项 FEISHU_*)\n`)
}

// ───────────────────────── push:.env → 表格 ─────────────────────────

async function push(cfg) {
  const local = readEnvFile(ENV_PATH)
  const skipped = flag("force") ? [] : [...local].map(([k]) => k).filter((k) => ENV_SPECIFIC_KEYS.includes(k))
  const payload = [...local].filter(
    ([k]) => !k.startsWith(BOOTSTRAP_PREFIX) && !skipped.includes(k),
  )
  if (skipped.length > 0) {
    console.log(`\n跳过 ${skipped.length} 项本地/线上本就不同的键:${skipped.join("、")}`)
    console.log(`  (要改线上的这几项就去表格里直接改;真想用本地值覆盖加 --force)`)
  }
  if (payload.length === 0) die("本地 .env 里没有可推送的配置")

  const token = await tenantToken(cfg)
  const { appToken, tableId, tableName } = await resolveTable(cfg, token)
  const { keyField, valueField } = await resolveFields(cfg, token, appToken, tableId)
  const records = await listRecords(cfg, token, appToken, tableId)

  const existing = new Map()
  for (const record of records) {
    const key = cellToString(record.fields?.[keyField]).trim()
    if (key) existing.set(key, record)
  }

  const creates = []
  const updates = []
  for (const [key, value] of payload) {
    const hit = existing.get(key)
    if (!hit) {
      creates.push({ key, fields: { [keyField]: key, [valueField]: value } })
    } else if (cellToString(hit.fields?.[valueField]) !== value) {
      updates.push({ key, record_id: hit.record_id, fields: { [valueField]: value } })
    }
  }

  console.log(`\n表格:${tableName ?? tableId}`)
  console.log(
    `  新增 ${creates.length} 项,覆盖 ${updates.length} 项,不变 ${payload.length - creates.length - updates.length} 项`,
  )
  for (const c of creates) console.log(`  + ${c.key} = ${mask(c.fields[valueField])}`)
  for (const u of updates) console.log(`  ~ ${u.key} = ${mask(u.fields[valueField])}`)

  if (flag("dry")) {
    console.log("\n--dry:没有实际写入。\n")
    return
  }
  // 接口只认 fields / record_id,key 是我自己带的日志字段,发之前摘掉
  if (creates.length) {
    await call(cfg, "POST", `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_create`, {
      token,
      body: { records: creates.map(({ fields }) => ({ fields })) },
    })
  }
  if (updates.length) {
    await call(cfg, "POST", `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_update`, {
      token,
      body: { records: updates.map(({ record_id, fields }) => ({ record_id, fields })) },
    })
  }
  console.log(`✓ 已同步到表格\n`)
}

// ───────────────────────── 入口 ─────────────────────────

const cfg = resolveConfig()
if (mode === "pull") await pull(cfg)
else if (mode === "push") await push(cfg)
else die(`未知子命令 ${mode}(可用:pull / push)`)
