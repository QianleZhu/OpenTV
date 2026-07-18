// Remotion CLI / Studio 配置（仅命令行 `remotion studio` / `remotion render` 用；
// 程序化渲染走 lib/video/render.ts，不读此文件）。
import { Config } from "@remotion/cli/config"

Config.setVideoImageFormat("jpeg")
Config.setOverwriteOutput(true)
