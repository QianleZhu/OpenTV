// 加载打包进来的 Noto Sans SC(可变字重)。
// 模块级 delayRender:被合成 import 时即触发,Studio 与服务器渲染都会等字体就绪,
// 从根上解决"无头 chromium 不带中文字体 → 中文变豆腐"的问题。
import { continueRender, delayRender, staticFile } from "remotion"

const handle = delayRender("load-noto-sans-sc")

const font = new FontFace(
  "Noto Sans SC",
  `url(${staticFile("fonts/NotoSansSC.ttf")}) format("truetype")`,
  { weight: "100 900" },
)

font
  .load()
  .then((loaded) => {
    document.fonts.add(loaded)
    continueRender(handle)
  })
  .catch((err) => {
    console.error("[load-fonts] Noto Sans SC 加载失败:", err)
    continueRender(handle)
  })

export const FONT_FAMILY = "Noto Sans SC"
