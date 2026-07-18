// Remotion 入口：注册合成根。Remotion Studio 与渲染服务(lib/video/render.ts)都从这里进。
import { registerRoot } from "remotion"
import { RemotionRoot } from "./Root"

registerRoot(RemotionRoot)
