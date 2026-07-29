// 用项目自己的 Evolink 管线重生成落地页剧照(nano-banana-pro,16:9,1K)。
// 运行:node --env-file=.env scripts/regen-landing-frames.mjs
// 输出:public/frames/*.jpg(同名覆盖,前端零改动)。一次性运维脚本。

import { writeFile, mkdir } from "node:fs/promises"

const KEY = process.env.EVOLINK_API_KEY
if (!KEY) {
  console.error("缺少 EVOLINK_API_KEY")
  process.exit(1)
}
const BASE = (process.env.EVOLINK_BASE_URL || "https://api.evolink.ai").replace(/\/$/, "")
const MODEL = "gemini-3-pro-image-preview" // nano-banana-pro
const STYLE =
  ", cinematic film still from a sci-fi comedy series, 35mm lens, soft diffused morning light, muted pastel blue color grading, gentle film grain, clean composition, no text, no watermark"

/** name → prompt(同一部「星际快递员」短剧的不同镜头,风格统一) */
const FRAMES = {
  ep1: "a lone small courier spaceship drifting past a vast pastel-blue nebula, tiny warm cockpit light",
  ep2: "close-up of a weathered parcel floating in zero gravity inside a cockpit, glowing address tag, shallow depth of field",
  ep3: "a space station docking bay in soft morning haze, a small courier ship gliding in, volumetric light shafts",
  ep4: "a young courier in a blue jacket silhouetted in a cockpit at sunrise, lens flare through the canopy",
  ep5: "a tiny round robot dog sitting on canvas mail bags in a cargo hold, one warm lamp",
  ep6: "an old faded photograph of a ship captain pinned above a control panel, dust motes in light",
  ep7: "a courier spaceship weaving through a sparse asteroid mail route, long shadows",
  "float-a": "vast wide establishing shot of a pastel nebula with a tiny courier ship, negative space",
  "float-b": "extreme close-up of a parcel address label with elegant printed type, shallow depth of field",
  sc1: "a parcel on a conveyor belt in a space post office, volumetric light, workers out of focus",
  sc2: "a long clean corridor of a space station, a courier walking away carrying a parcel",
  sc3: "an airlock door opening to starlight, a small package drifting out into space",
  char1: "a young courier in a blue jacket with a silver satchel standing at a spaceport, full body, morning light",
  char4: "the same young courier in a blue jacket seated in a cockpit, profile view, instrument glow",
  char9: "the same young courier in a blue jacket standing on a ring-station rooftop at dawn, wind in hair",
}

async function api(path, init) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json()
}

async function genOne(name, prompt) {
  const { id } = await api("/v1/images/generations", {
    method: "POST",
    body: JSON.stringify({ model: MODEL, prompt: prompt + STYLE, size: "16:9", quality: "1K" }),
  })
  if (!id) throw new Error(`${name}: 无任务 ID`)
  const started = Date.now()
  for (;;) {
    const task = await api(`/v1/tasks/${id}`)
    if (task.status === "completed") {
      const url = task.results?.[0]
      if (!url) throw new Error(`${name}: 完成但无结果`)
      const buf = new Uint8Array(await (await fetch(url)).arrayBuffer())
      await writeFile(`public/frames/${name}.jpg`, buf)
      console.log(`✓ ${name} (${Math.round(buf.length / 1024)}KB, ${Math.round((Date.now() - started) / 1000)}s)`)
      return
    }
    if (task.status === "failed") throw new Error(`${name}: ${task.error?.message ?? "failed"}`)
    if (Date.now() - started > 240_000) throw new Error(`${name}: 超时`)
    await new Promise((r) => setTimeout(r, 4000))
  }
}

await mkdir("public/frames", { recursive: true })
const entries = Object.entries(FRAMES)
// 3 路并发,失败单独重试一次
const queue = [...entries]
const worker = async () => {
  while (queue.length) {
    const [name, prompt] = queue.shift()
    try {
      await genOne(name, prompt)
    } catch (e) {
      console.warn(`↻ ${name} 重试:`, e.message)
      try {
        await genOne(name, prompt)
      } catch (e2) {
        console.error(`✗ ${name} 失败:`, e2.message)
      }
    }
  }
}
await Promise.all([worker(), worker(), worker()])
console.log("DONE")
