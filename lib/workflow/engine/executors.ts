// 桩执行器(D2):每个节点类型一个假实现,产出形状与端口声明一致。
// 引擎与画布观测这轮做真;下一轮把这里换成真 AI adapter,注册表接口不变。

export type ExecutionContext = {
  /// 按目标端口名装配好的上游产物
  inputs: Record<string, unknown>
  /// 节点配置(配置抽屉里填的)
  config: Record<string, unknown>
  /// 本次运行的硬输入(运行弹窗里填的)
  inputParams: Record<string, unknown>
}

export type NodeExecutor = (
  context: ExecutionContext,
) => Promise<Record<string, unknown>>

function topicOf(context: ExecutionContext): string {
  const fromSpec = (context.inputs.spec as { topic?: string } | undefined)?.topic
  const fromParams = context.inputParams.topic
  return fromSpec ?? (typeof fromParams === "string" ? fromParams : "未命名主题")
}

const STUB_EXECUTORS: Record<string, NodeExecutor> = {
  async inspiration_input({ inputParams }) {
    return {
      spec: {
        topic: typeof inputParams.topic === "string" ? inputParams.topic : "未命名主题",
        angle: "演示角度:从一个小人物的视角切入",
        characters: ["主角", "旁观者"],
      },
    }
  },

  async asset_input({ config }) {
    return {
      asset: {
        assetId: config.assetId ?? null,
        kind: config.kind ?? "image",
        url: "/project-covers/song-food.png",
        stub: true,
      },
    }
  },

  async script(context) {
    const topic = topicOf(context)
    const style = context.config.style ?? "narration"
    return {
      text: `【${topic}】(${String(style)} · 演示文案)那一天的风比往常更急。没有人想到,接下来发生的事会被讲述一千年……`,
    }
  },

  async generate_image({ config }) {
    return {
      image: {
        url: "/project-covers/deep-sea.png",
        size: config.size ?? "720x1280",
        quality: config.quality ?? "standard",
        stub: true,
      },
    }
  },

  async generate_video({ config }) {
    return {
      video: {
        url: "stub://video/main.mp4",
        durationSec: Number(config.duration ?? 5),
        stub: true,
      },
      cover: { url: "/project-covers/cyber-commute.png", stub: true },
    }
  },

  async tts({ inputs, config }) {
    const text = typeof inputs.text === "string" ? inputs.text : ""
    return {
      audio: {
        url: "stub://audio/narration.mp3",
        voice: config.voice ?? "female",
        speed: Number(config.speed ?? 1),
        durationSec: Math.max(2, Math.round(text.length / 5)),
        stub: true,
      },
    }
  },

  async filter({ inputs, config }) {
    return {
      image: {
        ...(typeof inputs.image === "object" && inputs.image ? inputs.image : {}),
        preset: config.preset ?? "none",
        stub: true,
      },
    }
  },

  async compose() {
    return {
      video: { url: "stub://video/final-cut.mp4", durationSec: 32, stub: true },
    }
  },

  async publish({ config }) {
    return {
      published: {
        platform: config.platform ?? "douyin",
        note: "已发布(演示)",
        stub: true,
      },
    }
  },

  async interface({ config }) {
    const url = config.url
    if (typeof url !== "string" || url.length === 0) {
      // 故意留的失败演示口:没配接口地址就真的失败
      throw new Error("Interface 节点未配置接口地址")
    }
    return { data: { ok: true, url, stub: true } }
  },

  async agent({ inputs, config }) {
    return {
      output: {
        prompt: config.prompt ?? "",
        temperature: Number(config.temperature ?? 0.7),
        echo: inputs.input ?? null,
        note: "Agent 节点演示输出",
        stub: true,
      },
    }
  },
}

export async function executeNodeStub(
  nodeType: string,
  context: ExecutionContext,
): Promise<Record<string, unknown>> {
  const executor = STUB_EXECUTORS[nodeType]
  if (!executor) throw new Error(`未知节点类型 "${nodeType}",无法执行`)
  return executor(context)
}
