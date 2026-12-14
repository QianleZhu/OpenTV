// 预览和导出共用字体加载，等待句柄只在渲染根组件挂载后创建。
import { useLayoutEffect } from "react"
import { continueRender, delayRender, staticFile } from "remotion"

export const FONT_FAMILY = "Noto Sans SC"

// 中文字体只需在每个页面注册一次。
async function loadFont() {
  const font = new FontFace(FONT_FAMILY, "url(" + staticFile("fonts/NotoSansSC.ttf") + ") format('truetype')", { weight: "100 900" })
  document.fonts.add(await font.load())
}

const ready = loadFont().catch((error) => console.error("[load-fonts] 中文字体加载失败", error))

// 在同一次挂载内配对创建和释放句柄，避免初始化阶段遗留定时器中断长片渲染。
export function useRenderFont() {
  useLayoutEffect(() => {
    const handle = delayRender("load-noto-sans-sc")
    let active = true
    // 加载完成或卸载都只释放一次。
    function finish() {
      if (active) continueRender(handle)
      active = false
    }
    void ready.then(finish)
    return finish
  }, [])
}
