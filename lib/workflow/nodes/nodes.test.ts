import { describe, expect, it, vi } from "vitest"
import { generateText } from "ai"
import type { AiGateway } from "@/lib/ai/gateway"
import type { NodeActivity, NodeRuntimeContext } from "../node-spec"
import { getWorkflowNode, WORKFLOW_NODES } from "./registry"
import { buildAgentOutputSchema, renderPromptTemplate } from "./agent"
import { CONTENT_SLICE_KEY } from "./content-input"
import { ASSET_SLICE_KEY } from "./asset-ref"

// 局部替换 generateText(agent 节点的代理循环入口),其余 ai 导出(tool/stepCountIs)保持原样
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: vi.fn(),
}))
const generateTextMock = vi.mocked(generateText)

function fakeGateway(over: Partial<AiGateway> = {}): AiGateway {
  return {
    chatComplete: vi.fn(async () => "生成的文案"),
    createImageTask: vi.fn(async () => "task-1"),
    createSpeechTask: vi.fn(async () => "task-s1"),
    createVideoTask: vi.fn(async () => "task-v1"),
    pollTask: vi.fn(async () => ["https://cdn.evolink.ai/img-1"]),
    ...over,
  }
}

function ctx(over: Partial<NodeRuntimeContext> = {}): NodeRuntimeContext {
  return {
    inputs: {},
    config: {},
    inputParams: {},
    ai: null,
    agentModel: null,
    ...over,
  }
}

/// agent 测试用:任何字符串都当模型实例返回(generateText 已 mock,不会真调)
const fakeAgentModel = (id?: string) =>
  ({ modelId: id ?? "default" }) as unknown as ReturnType<
    NonNullable<NodeRuntimeContext["agentModel"]>
  >

function node(type: string) {
  const found = getWorkflowNode(type)
  if (!found) throw new Error(`节点 ${type} 未注册`)
  return found
}

/* ---------------- 注册表本身 ---------------- */

describe("registry", () => {
  it("has unique node types and every node can execute", () => {
    const types = WORKFLOW_NODES.map((n) => n.type)
    expect(new Set(types).size).toBe(types.length)
    for (const n of WORKFLOW_NODES) {
      expect(typeof n.execute).toBe("function")
    }
  })

  it("returns undefined for unknown types", () => {
    expect(getWorkflowNode("teleport")).toBeUndefined()
  })
})

/* ---------------- 预览节点(透传,供画布按原比例渲染) ---------------- */

describe("preview nodes", () => {
  it("preview_image / preview_video 透传上游媒体到本步 output", async () => {
    const img = await node("preview_image").execute(
      ctx({ inputs: { image: { url: "https://x/a.png" } } }),
    )
    expect(img.image).toEqual({ url: "https://x/a.png" })

    const vid = await node("preview_video").execute(
      ctx({ inputs: { video: { url: "https://x/a.mp4" } } }),
    )
    expect(vid.video).toEqual({ url: "https://x/a.mp4" })
  })
})

/* ---------------- 演示降级(ai: null) ---------------- */

describe("demo fallback (no AI configured)", () => {
  it("inspiration_input builds a spec from inputParams", async () => {
    const out = await node("inspiration_input").execute(
      ctx({ inputParams: { topic: "赤壁之战" } }),
    )
    expect(out.spec).toMatchObject({ topic: "赤壁之战" })
  })

  it("inspiration_input demo output honors its declared static schema (contract)", async () => {
    const def = node("inspiration_input")
    const declared = def.outputs.find((p) => p.name === "spec")!.schema!.map((r) => r.key)
    const out = await def.execute(ctx({ inputParams: { topic: "x" } }))
    const spec = out.spec as Record<string, unknown>
    for (const key of declared) expect(spec).toHaveProperty(key) // execute 必须产出声明的每个字段
  })

  it("script writes demo copy that carries the topic through", async () => {
    const out = await node("script").execute(
      ctx({ inputs: { spec: { topic: "赤壁之战" } } }),
    )
    expect(typeof out.text).toBe("string")
    expect(out.text as string).toContain("赤壁之战")
  })

  it("generate_video_frames emits both video and cover ports", async () => {
    const out = await node("generate_video_frames").execute(ctx())
    expect(out.video).toBeDefined()
    expect(out.cover).toBeDefined()
  })

  it("generate_video_reference emits both video and cover ports", async () => {
    const out = await node("generate_video_reference").execute(ctx())
    expect(out.video).toBeDefined()
    expect(out.cover).toBeDefined()
  })

  it("agent stub emits only the text port when JSON output is off", async () => {
    const out = await node("agent").execute(
      ctx({ inputs: { input: { a: 1 } }, config: { prompt: "x" } }),
    )
    expect(out.text).toEqual(expect.any(String))
    expect(out.output).toBeUndefined() // 二选一:关 JSON 不产出结构化端口
  })

  it("agent stub emits only the structured port (schema keys) when JSON output is on", async () => {
    const out = await node("agent").execute(
      ctx({
        config: {
          prompt: "x",
          jsonOutput: true,
          outputSchema: [
            { key: "title", type: "string", description: "书名" },
            { key: "", type: "string", description: "空键要被忽略" },
          ],
        },
      }),
    )
    expect(Object.keys(out.output as object)).toEqual(["title"])
    expect(out.text).toBeUndefined()
  })
})

/* ---------------- 媒体聚合 aggregate_* ---------------- */

describe("aggregate nodes", () => {
  it("collects connected image inputs in port order into an array", async () => {
    const out = await node("aggregate_image").execute(
      ctx({
        inputs: {
          image1: { url: "https://oss.test/a.png" },
          image3: { url: "https://oss.test/c.png" },
          image5: { url: "https://oss.test/e.png" },
        },
      }),
    )
    // 按 image1→image5 顺序收集,跳过未连接的 image2/image4
    expect(out.images).toEqual([
      { url: "https://oss.test/a.png" },
      { url: "https://oss.test/c.png" },
      { url: "https://oss.test/e.png" },
    ])
  })

  it("returns an empty array when nothing is connected", async () => {
    const out = await node("aggregate_image").execute(ctx())
    expect(out.images).toEqual([])
  })

  it("audio and video aggregates output their own array ports", async () => {
    const audio = await node("aggregate_audio").execute(
      ctx({ inputs: { audio1: { url: "https://oss.test/a.mp3" } } }),
    )
    expect(audio.audios).toEqual([{ url: "https://oss.test/a.mp3" }])

    const video = await node("aggregate_video").execute(
      ctx({ inputs: { video2: { url: "https://oss.test/b.mp4" } } }),
    )
    expect(video.videos).toEqual([{ url: "https://oss.test/b.mp4" }])
  })

  it("declares numbered image inputs (AGGREGATE_MAX=9) and one array output", () => {
    const def = node("aggregate_image")
    expect(def.inputs.map((p) => p.name)).toEqual([
      "image1", "image2", "image3", "image4", "image5", "image6", "image7", "image8", "image9",
    ])
    expect(def.inputs.every((p) => p.type === "image")).toBe(true)
    expect(def.outputs).toEqual([{ name: "images", type: "image[]" }])
  })
})

/* ---------------- 文案 script ---------------- */

describe("script (real)", () => {
  it("builds a prompt from spec and style, returns the text port", async () => {
    const chatComplete = vi.fn(
      async (params: { messages: { role: string; content: string }[] }) => {
        const user = params.messages.find((m) => m.role === "user")
        expect(user?.content).toContain("赤壁之战")
        expect(user?.content).toContain("谋士视角")
        expect(user?.content).toContain("解说")
        return "真实文案内容"
      },
    )

    const out = await node("script").execute(
      ctx({
        inputs: { spec: { topic: "赤壁之战", angle: "谋士视角" } },
        config: { style: "commentary" },
        ai: fakeGateway({ chatComplete }),
      }),
    )
    expect(out.text).toBe("真实文案内容")
  })

  it("passes configured model through and omits default temperature", async () => {
    const chatComplete = vi.fn(
      async (params: { model?: string; temperature?: number }) => {
        expect(params.model).toBe("gpt-5.6-sol")
        expect(params.temperature).toBeUndefined() // 温度=1(默认)不传
        return "文案"
      },
    )
    await node("script").execute(
      ctx({
        inputs: { spec: { topic: "x" } },
        config: { model: "gpt-5.6", temperature: 1 },
        ai: fakeGateway({ chatComplete }),
      }),
    )
    expect(chatComplete).toHaveBeenCalledTimes(1)
  })

  it("passes a non-default temperature through", async () => {
    const chatComplete = vi.fn(
      async (params: { model?: string; temperature?: number }) => {
        expect(params.model).toBe("gpt-5.1-chat") // 空值经注册表回落默认模型
        expect(params.temperature).toBe(0.7)
        return "文案"
      },
    )
    await node("script").execute(
      ctx({
        inputs: { spec: { topic: "x" } },
        config: { model: "", temperature: 0.7 },
        ai: fakeGateway({ chatComplete }),
      }),
    )
    expect(chatComplete).toHaveBeenCalledTimes(1)
  })
})

/* ---------------- 生图 generate_image ---------------- */

describe("generate_image (real)", () => {
  it("maps config to API params and returns the image port", async () => {
    const createImageTask = vi.fn(
      async (params: { prompt: string; model?: string; size?: string; quality?: string }) => {
        expect(params.prompt).toBe("一段画面描述")
        expect(params.model).toBe("gpt-image-2")
        expect(params.size).toBe("16:9")
        expect(params.quality).toBe("high")
        return "task-9"
      },
    )
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/out.png"])

    const out = await node("generate_image").execute(
      ctx({
        inputs: { prompt: "一段画面描述" },
        config: { size: "16:9", quality: "high" },
        ai: fakeGateway({ createImageTask, pollTask }),
      }),
    )
    expect(out.image).toMatchObject({
      url: "https://cdn.evolink.ai/out.png",
      size: "16:9",
      model: "gpt-image-2",
    })
  })

  it("passes model and model-specific quality straight through", async () => {
    // 暂时只保留 gpt-image-2:验证所选模型 + 质量档位原样透传到网关
    const createImageTask = vi.fn(
      async (params: { model?: string; quality?: string }) => {
        expect(params.model).toBe("gpt-image-2")
        expect(params.quality).toBe("low")
        return "task-2"
      },
    )
    const out = await node("generate_image").execute(
      ctx({
        inputs: { prompt: "画面" },
        config: { model: "gpt-image-2", quality: "low" },
        ai: fakeGateway({ createImageTask }),
      }),
    )
    expect(out.image).toMatchObject({ model: "gpt-image-2" })
  })

  it("rejects when the prompt input is missing", async () => {
    await expect(
      node("generate_image").execute(ctx({ ai: fakeGateway() })),
    ).rejects.toThrow("画面描述")
  })
})

/* ---------------- 配音 tts ---------------- */

describe("tts (real)", () => {
  it("submits upstream text with speed and returns the audio port", async () => {
    const createSpeechTask = vi.fn(
      async (params: { prompt: string; speechRate?: number }) => {
        expect(params.prompt).toBe("要念的文案")
        expect(params.speechRate).toBe(1.5)
        return "task-s9"
      },
    )
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/audio.mp3"])

    const out = await node("tts").execute(
      ctx({
        inputs: { text: "要念的文案" },
        config: { speed: 1.5 },
        ai: fakeGateway({ createSpeechTask, pollTask }),
      }),
    )
    expect(out.audio).toMatchObject({ url: "https://cdn.evolink.ai/audio.mp3" })
  })

  it("rejects when text input is missing", async () => {
    await expect(node("tts").execute(ctx({ ai: fakeGateway() }))).rejects.toThrow("文案")
  })

  it("resolves the canonical voice id and passes the provider voice through", async () => {
    const { resolveVoiceId } = await import("@/lib/ai/voice-registry")
    const createSpeechTask = vi.fn(async (params: { voice?: string }) => {
      // 节点存规范音色 ID(如角色.音色),执行时经注册表解析为供应商音色
      expect(params.voice).toBe(resolveVoiceId("laozhe-male-1"))
      return "task-s10"
    })
    await node("tts").execute(
      ctx({
        inputs: { text: "小家伙,你的斗气有点意思" },
        config: { voice: "laozhe-male-1" },
        ai: fakeGateway({ createSpeechTask }),
      }),
    )
    expect(createSpeechTask).toHaveBeenCalledTimes(1)
  })
})

/* ---------------- 首尾帧图片生视频 generate_video_frames ---------------- */

describe("generate_video_frames (real)", () => {
  it("feeds first (+optional last) frame + prompt, uses the i2v model, passes cover through", async () => {
    const createVideoTask = vi.fn(
      async (params: {
        prompt: string
        imageUrls: string[]
        model?: string
        durationSec?: number
        aspectRatio?: string
        videoUrls?: string[]
        audioUrls?: string[]
      }) => {
        // image = 首帧,image2 = 尾帧,按位置进 imageUrls
        expect(params.imageUrls).toEqual([
          "https://oss.test/first.png",
          "https://oss.test/last.png",
        ])
        expect(params.prompt).toContain("推进")
        expect(params.model).toBe("seedance-2.0-image-to-video")
        expect(params.durationSec).toBe(8)
        expect(params.aspectRatio).toBe("adaptive")
        // 首尾帧节点不涉及参考视频/音频
        expect(params.videoUrls).toBeUndefined()
        expect(params.audioUrls).toBeUndefined()
        return "task-v9"
      },
    )
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/clip.mp4"])

    const out = await node("generate_video_frames").execute(
      ctx({
        inputs: {
          prompt: "镜头缓慢推进,气泡自然上升",
          image: { url: "https://oss.test/first.png" },
          image2: { url: "https://oss.test/last.png" },
        },
        config: { duration: 8 },
        ai: fakeGateway({ createVideoTask, pollTask }),
      }),
    )
    expect(out.video).toMatchObject({ url: "https://cdn.evolink.ai/clip.mp4" })
    expect(out.cover).toMatchObject({ url: "https://oss.test/first.png" })
  })

  it("clamps duration into the provider's 4-15s range", async () => {
    const createVideoTask = vi.fn(async (params: { durationSec?: number }) => {
      expect(params.durationSec).toBe(4) // 配置里的 duration:2 被钳到下限
      return "task-v2"
    })
    await node("generate_video_frames").execute(
      ctx({
        inputs: { prompt: "缓慢推进", image: { url: "https://oss.test/f.png" } },
        config: { duration: 2 },
        ai: fakeGateway({ createVideoTask }),
      }),
    )
    expect(createVideoTask).toHaveBeenCalledTimes(1)
  })

  it("rejects when the first-frame image input is missing", async () => {
    await expect(
      node("generate_video_frames").execute(
        ctx({ inputs: { prompt: "x" }, ai: fakeGateway() }),
      ),
    ).rejects.toThrow("图片")
  })

  it("rejects when only the tail frame is connected — 尾帧不能顶替首帧", async () => {
    // image_urls 按位置=帧:只连 image2 时若放行,尾帧会被当成首帧发给模型
    await expect(
      node("generate_video_frames").execute(
        ctx({
          inputs: { prompt: "x", image2: { url: "https://oss.test/last.png" } },
          ai: fakeGateway(),
        }),
      ),
    ).rejects.toThrow("首帧")
  })
})

/* ---------------- 参考图生视频 generate_video_reference ---------------- */

describe("generate_video_reference (real)", () => {
  it("feeds an image[] array + reference video/audio, uses the ref model", async () => {
    const createVideoTask = vi.fn(
      async (params: {
        prompt: string
        imageUrls: string[]
        model?: string
        videoUrls?: string[]
        audioUrls?: string[]
      }) => {
        expect(params.imageUrls).toEqual([
          "https://oss.test/ref-a.png",
          "https://oss.test/ref-b.png",
        ])
        expect(params.model).toBe("seedance-2.0-reference-to-video")
        expect(params.videoUrls).toEqual(["https://oss.test/ref.mp4"])
        expect(params.audioUrls).toEqual(["https://oss.test/bgm.mp3"])
        return "task-r1"
      },
    )
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/ref-clip.mp4"])

    const out = await node("generate_video_reference").execute(
      ctx({
        inputs: {
          prompt: "以参考图的主体与画风生成",
          images: [
            { url: "https://oss.test/ref-a.png" },
            { url: "https://oss.test/ref-b.png" },
          ],
          videos: [{ url: "https://oss.test/ref.mp4" }],
          audios: [{ url: "https://oss.test/bgm.mp3" }],
        },
        config: {},
        ai: fakeGateway({ createVideoTask, pollTask }),
      }),
    )
    expect(out.video).toMatchObject({ url: "https://cdn.evolink.ai/ref-clip.mp4" })
    // cover 尽力而为:取第一张参考图
    expect(out.cover).toMatchObject({ url: "https://oss.test/ref-a.png" })
  })

  it("rejects when no reference image is provided", async () => {
    await expect(
      node("generate_video_reference").execute(
        ctx({ inputs: { prompt: "x", images: [] }, ai: fakeGateway() }),
      ),
    ).rejects.toThrow("参考图")
  })

  it("prepends the @素材N mapping line derived from labelled references (Seedance 硬语法)", async () => {
    const createVideoTask = vi.fn(async (params: { prompt: string; imageUrls: string[] }) => {
      // 映射行由节点按 images/audios 的实际顺序机械生成——换绑/调序自动跟随,导演不用背序号
      expect(params.prompt).toBe(
        "参考素材映射:萧炎=@图片1,纳兰嫣然=@图片2;萧炎音色=@音频1。\n镜头:萧炎挥拳,纳兰嫣然挥剑",
      )
      expect(params.imageUrls).toEqual(["https://oss.test/xy.png", "https://oss.test/ny.png"])
      return "task-r2"
    })
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/clip.mp4"])

    await node("generate_video_reference").execute(
      ctx({
        inputs: {
          prompt: "镜头:萧炎挥拳,纳兰嫣然挥剑",
          images: [
            { url: "https://oss.test/xy.png", label: "萧炎" },
            { url: "https://oss.test/ny.png", label: "纳兰嫣然" },
          ],
          audios: [{ url: "https://oss.test/xy.mp3", label: "萧炎音色" }],
        },
        ai: fakeGateway({ createVideoTask, pollTask }),
      }),
    )
    expect(createVideoTask).toHaveBeenCalledTimes(1)
  })

  it("引用语法随模型:Kling O3 用 <<<image_N>>> 生成映射行(三尖括号,而非 @图片N)", async () => {
    const createVideoTask = vi.fn(async (params: { prompt: string; model?: string; durationSec?: number }) => {
      expect(params.model).toBe("kling-o3-reference-to-video")
      expect(params.prompt).toBe(
        "参考素材映射:萧炎=<<<image_1>>>,纳兰嫣然=<<<image_2>>>。\n镜头:萧炎挥拳",
      )
      // 时长按 Kling 约束钳到 3-10:传 15 → 10
      expect(params.durationSec).toBe(10)
      return "task-k1"
    })
    const pollTask = vi.fn(async () => ["https://cdn.evolink.ai/kling.mp4"])
    await node("generate_video_reference").execute(
      ctx({
        inputs: {
          prompt: "镜头:萧炎挥拳",
          images: [
            { url: "https://oss.test/xy.png", label: "萧炎" },
            { url: "https://oss.test/ny.png", label: "纳兰嫣然" },
          ],
        },
        config: { model: "kling-o3-ref", duration: 15 },
        ai: fakeGateway({ createVideoTask, pollTask }),
      }),
    )
    expect(createVideoTask).toHaveBeenCalledTimes(1)
  })

  it("leaves the prompt untouched when no reference carries a label", async () => {
    const createVideoTask = vi.fn(async (params: { prompt: string }) => {
      expect(params.prompt).toBe("镜头:推进")
      return "task-r3"
    })
    await node("generate_video_reference").execute(
      ctx({
        inputs: { prompt: "镜头:推进", images: [{ url: "https://oss.test/a.png" }] },
        ai: fakeGateway({ createVideoTask }),
      }),
    )
    expect(createVideoTask).toHaveBeenCalledTimes(1)
  })

  it("takes the cover from the filtered reference list, not the raw first element", async () => {
    // 首元素 URL 非法会被过滤出下发列表;cover 必须与实际使用的参考一致
    const out = await node("generate_video_reference").execute(
      ctx({
        inputs: {
          prompt: "x",
          images: [{ url: "stub://bad" }, { url: "https://oss.test/good.png", label: "萧炎" }],
        },
        ai: fakeGateway({
          createVideoTask: vi.fn(async () => "task-r4"),
          pollTask: vi.fn(async () => ["https://cdn.evolink.ai/c.mp4"]),
        }),
      }),
    )
    expect(out.cover).toMatchObject({ url: "https://oss.test/good.png" })
  })

  it("rejects when reference counts exceed Seedance hard limits (图≤9/视频≤3/音频≤3)", async () => {
    const many = (n: number, ext: string) =>
      Array.from({ length: n }, (_, i) => ({ url: `https://oss.test/${i}.${ext}` }))
    await expect(
      node("generate_video_reference").execute(
        ctx({ inputs: { prompt: "x", images: many(10, "png") }, ai: fakeGateway() }),
      ),
    ).rejects.toThrow("9")
    await expect(
      node("generate_video_reference").execute(
        ctx({
          inputs: { prompt: "x", images: many(1, "png"), videos: many(4, "mp4") },
          ai: fakeGateway(),
        }),
      ),
    ).rejects.toThrow("视频")
    await expect(
      node("generate_video_reference").execute(
        ctx({
          inputs: { prompt: "x", images: many(1, "png"), audios: many(4, "mp3") },
          ai: fakeGateway(),
        }),
      ),
    ).rejects.toThrow("音频")
  })
})

/* ---------------- Agent(代理循环,mock generateText) ---------------- */

describe("agent (real, AI SDK loop)", () => {
  it("enforces the declared schema and returns the parsed object when JSON output is on", async () => {
    // 开启 JSON 输出:框架解析后的结果放在 result.output
    generateTextMock.mockResolvedValueOnce({
      text: '{"idea": "深海冷光"}',
      output: { idea: "深海冷光" },
    } as unknown as Awaited<ReturnType<typeof generateText>>)

    const out = await node("agent").execute(
      ctx({
        inputs: { input: { note: "上游数据" } },
        config: {
          prompt: "你是选题专家",
          tools: ["http_request"],
          maxTurns: 3,
          jsonOutput: true,
          outputSchema: [{ key: "idea", type: "string", description: "一句话选题" }],
        },
        agentModel: fakeAgentModel,
      }),
    )

    expect(out.output).toEqual({ idea: "深海冷光" }) // 来自 result.output,非手动 JSON.parse
    expect(out.text).toBeUndefined() // 结构化时只出 output 端口,不同时出 text
    const args = generateTextMock.mock.calls.at(-1)![0]
    expect(args.system).toBe("你是选题专家")
    expect(String(args.prompt)).toContain("上游数据")
    expect(Object.keys(args.tools ?? {})).toEqual(["http_request"]) // 只挂勾选的工具
    expect(args.stopWhen).toBeDefined() // 轮次上限已设置
    expect(args.output).toBeDefined() // 结构化输出规范已挂载(Output.object)
  })

  it("wraps the reply in the text port when JSON output is off", async () => {
    generateTextMock.mockResolvedValueOnce({
      text: "纯文本回答",
    } as Awaited<ReturnType<typeof generateText>>)

    const out = await node("agent").execute(
      ctx({ config: { prompt: "随便聊聊" }, agentModel: fakeAgentModel }),
    )
    expect(out.text).toBe("纯文本回答")
    expect(out.output).toBeUndefined() // 二选一:关 JSON 不产出结构化端口
    // 关闭时不挂结构化规范,纯文本走普通生成
    expect(generateTextMock.mock.calls.at(-1)![0].output).toBeUndefined()
  })

  it("injects upstream data into the user prompt template", async () => {
    generateTextMock.mockResolvedValueOnce({
      text: "正文…",
    } as Awaited<ReturnType<typeof generateText>>)

    await node("agent").execute(
      ctx({
        inputs: { input: { title: "赤壁夜火", chapters: [{ summary: "乌林水寨起风" }] } },
        inputParams: { topic: "三国" },
        config: {
          prompt: "你是小说家",
          userPrompt: "书名《{{input.title}}》,主题 {{topic}},梗概:{{input.chapters.0.summary}}",
        },
        agentModel: fakeAgentModel,
      }),
    )

    const args = generateTextMock.mock.calls.at(-1)![0]
    expect(args.system).toBe("你是小说家")
    // user 消息 = 渲染后的模板,而非原始 JSON 转储
    expect(args.prompt).toBe("书名《赤壁夜火》,主题 三国,梗概:乌林水寨起风")
  })

  it("falls back to dumping the whole input when no user template is set", async () => {
    generateTextMock.mockResolvedValueOnce({
      text: "ok",
    } as Awaited<ReturnType<typeof generateText>>)

    await node("agent").execute(
      ctx({
        inputs: { input: { a: 1 } },
        config: { prompt: "你是助手" },
        agentModel: fakeAgentModel,
      }),
    )
    const args = generateTextMock.mock.calls.at(-1)![0]
    expect(String(args.prompt)).toContain('"a": 1') // 无模板 → 整体 JSON 转储
  })

  it("emits free-form structured output when jsonOutput is on but no schema is defined", async () => {
    // 端口显示的是 output(结构化),execute 必须也产出 output——即使没定义字段(自由 JSON)
    generateTextMock.mockResolvedValueOnce({
      output: { anything: "自由结构" },
      text: "{...}",
    } as unknown as Awaited<ReturnType<typeof generateText>>)

    const out = await node("agent").execute(
      ctx({
        config: { prompt: "写点东西", jsonOutput: true, outputSchema: [] },
        agentModel: fakeAgentModel,
      }),
    )
    expect(out.output).toEqual({ anything: "自由结构" })
    expect(out.text).toBeUndefined() // 与端口一致:开 JSON 只产出 output
    expect(generateTextMock.mock.calls.at(-1)![0].output).toBeDefined() // 挂了 Output 规范
  })

  it("reports each loop step as an activity when an emitter is provided", async () => {
    // 让 mock 在返回前回调 onStepFinish,模拟框架循环里的一步(含一次工具调用)
    generateTextMock.mockImplementationOnce(async (opts) => {
      opts.onStepFinish?.({
        text: "查完了",
        toolCalls: [{ toolName: "http_request", input: { url: "x" }, toolCallId: "c1" }],
        toolResults: [{ toolCallId: "c1", output: "ok" }],
      } as never)
      return { text: "done" } as Awaited<ReturnType<typeof generateText>>
    })

    const activities: NodeActivity[] = []
    await node("agent").execute(
      ctx({
        config: { prompt: "查一下", tools: ["http_request"] },
        agentModel: fakeAgentModel,
        emitActivity: (a) => activities.push(a),
      }),
    )

    expect(activities).toHaveLength(1)
    expect(activities[0]).toMatchObject({
      step: 1,
      tools: [{ name: "http_request", input: { url: "x" }, output: "ok" }],
      text: "查完了",
    })
  })

  it("does not wire onStepFinish when no emitter is provided", async () => {
    generateTextMock.mockResolvedValueOnce({
      text: "无回调",
    } as Awaited<ReturnType<typeof generateText>>)

    await node("agent").execute(
      ctx({ config: { prompt: "随便" }, agentModel: fakeAgentModel }),
    )
    expect(generateTextMock.mock.calls.at(-1)![0].onStepFinish).toBeUndefined()
  })

  it("rejects when the prompt is not configured", async () => {
    await expect(
      node("agent").execute(ctx({ agentModel: fakeAgentModel })),
    ).rejects.toThrow("提示词")
  })
})

describe("renderPromptTemplate", () => {
  const scope = {
    input: { title: "赤壁夜火", chapters: [{ summary: "乌林水寨起风" }] },
    params: { topic: "三国" },
  }

  it("injects input paths, params and bare param names", () => {
    expect(renderPromptTemplate("《{{input.title}}》", scope)).toBe("《赤壁夜火》")
    expect(renderPromptTemplate("{{input.chapters.0.summary}}", scope)).toBe("乌林水寨起风")
    expect(renderPromptTemplate("{{topic}}", scope)).toBe("三国")
    expect(renderPromptTemplate("{{params.topic}}", scope)).toBe("三国")
  })

  it("stringifies object values and blanks out missing paths", () => {
    expect(renderPromptTemplate("{{input}}", scope)).toContain("赤壁夜火")
    expect(renderPromptTemplate("[{{input.missing.deep}}]", scope)).toBe("[]")
  })

  it("tolerates whitespace inside braces", () => {
    expect(renderPromptTemplate("{{  input.title  }}", scope)).toBe("赤壁夜火")
  })
})

describe("buildAgentOutputSchema", () => {
  it("maps scalar, array, object and json rows to a strict JSON Schema", () => {
    const schema = buildAgentOutputSchema([
      { key: "title", type: "string", description: "书名" },
      { key: "count", type: "number", description: "章数" },
      { key: "tags", type: "array", description: "标签", items: { key: "", type: "string", description: "" } },
      { key: "meta", type: "json", description: "任意结构" },
      { key: "  ", type: "string", description: "空键忽略" },
    ])

    expect(schema.type).toBe("object")
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(["title", "count", "tags", "meta"])
    const props = schema.properties as Record<string, { type?: unknown; items?: unknown }>
    expect(props.title.type).toBe("string")
    expect(props.count.type).toBe("number")
    expect(props.tags).toMatchObject({ type: "array", items: { type: "string" } })
    expect(props.meta.type).toBeUndefined() // json = 任意结构,不加 type 约束
  })

  it("recurses into nested objects and arrays-of-objects", () => {
    const schema = buildAgentOutputSchema([
      {
        key: "author",
        type: "object",
        description: "作者",
        fields: [{ key: "name", type: "string", description: "姓名" }],
      },
      {
        key: "chapters",
        type: "array",
        description: "章节",
        items: {
          key: "",
          type: "object",
          description: "",
          fields: [
            { key: "title", type: "string", description: "章节名" },
            { key: "summary", type: "string", description: "梗概" },
          ],
        },
      },
    ])

    const props = schema.properties as Record<string, Record<string, unknown>>
    // 嵌套对象:递归成 object schema
    expect(props.author).toMatchObject({
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    })
    // 对象数组:items 本身是严格 object schema
    expect(props.chapters).toMatchObject({
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, summary: { type: "string" } },
        required: ["title", "summary"],
        additionalProperties: false,
      },
    })
  })

  it("maps media fields to a {url} object schema (single shape with port values)", () => {
    const schema = buildAgentOutputSchema([
      { key: "参考图", type: "image", description: "定妆照" },
    ])
    const props = schema.properties as Record<string, Record<string, unknown>>
    expect(props["参考图"]).toMatchObject({
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    })
  })

  it("treats an array with no item spec as an array of anything", () => {
    const schema = buildAgentOutputSchema([
      { key: "list", type: "array", description: "任意列表" },
    ])
    const props = schema.properties as Record<string, { type?: unknown; items?: unknown }>
    expect(props.list).toMatchObject({ type: "array" })
    expect(props.list.items).toEqual({}) // {} = 任意元素
  })
})

/* ---------------- 引用解析 resolve_refs(通用名字 JOIN) ---------------- */

describe("resolve_refs", () => {
  const roles = [
    {
      名字: "萧炎",
      参考图: { url: "https://oss.test/xy.png", assetId: "a1" },
      音色样本: { url: "https://oss.test/xy.mp3" },
    },
    {
      名字: "纳兰嫣然",
      参考图: { url: "https://oss.test/ny.png" },
      音色样本: { url: "https://oss.test/ny.mp3" },
    },
    { 名字: "药老", 参考图: null, 音色样本: null },
  ]
  const scenes = [{ 名字: "云岚宗大殿广场", 参考图: { url: "https://oss.test/sc.png" } }]
  const group = {
    时长秒: 15,
    场景: "云岚宗大殿广场",
    分镜: [
      { 起止秒: "0-3s", 画面描述: "对峙", 出场角色: ["萧炎", "纳兰嫣然"] },
      { 起止秒: "3-8s", 画面描述: "突进", 出场角色: ["纳兰嫣然"] },
      { 起止秒: "8-15s", 画面描述: "对拳", 出场角色: ["萧炎", "纳兰嫣然"] },
    ],
  }
  // 漫剧「出场角色」预设:沿路径遇数组自动展开,取参考图+音色样本
  const castConfig = { refPath: "分镜.出场角色", imageField: "参考图", audioField: "音色样本" }

  it("按配置路径 JOIN:数组自动展开、首次出场序、跨镜去重、label=名字", async () => {
    const out = await node("resolve_refs").execute(
      ctx({ inputs: { data: group, catalog: roles }, config: castConfig }),
    )
    expect(out.images).toEqual([
      { url: "https://oss.test/xy.png", label: "萧炎", assetId: "a1" },
      { url: "https://oss.test/ny.png", label: "纳兰嫣然" },
    ])
    expect(out.audios).toEqual([
      { url: "https://oss.test/xy.mp3", label: "萧炎音色" },
      { url: "https://oss.test/ny.mp3", label: "纳兰嫣然音色" },
    ])
  })

  it("链式合并:透传上游 images/audios,本次解析追加在后(场景殿后)", async () => {
    const upstream = await node("resolve_refs").execute(
      ctx({ inputs: { data: group, catalog: roles }, config: castConfig }),
    )
    const out = await node("resolve_refs").execute(
      ctx({
        inputs: { data: group, catalog: scenes, images: upstream.images, audios: upstream.audios },
        config: { refPath: "场景", imageField: "参考图" },
      }),
    )
    expect((out.images as { label: string }[]).map((i) => i.label)).toEqual([
      "萧炎",
      "纳兰嫣然",
      "云岚宗大殿广场",
    ])
    expect((out.audios as unknown[]).length).toBe(2) // 音频原样透传
  })

  it("通用于任意名录:产品表按「产品名」引用(键名可配置)", async () => {
    const products = [{ 产品名: "青柠气泡水", 主图: { url: "https://oss.test/soda.png" } }]
    const out = await node("resolve_refs").execute(
      ctx({
        inputs: { data: { 本期产品: ["青柠气泡水"] }, catalog: products },
        config: { refPath: "本期产品", nameKey: "产品名", imageField: "主图" },
      }),
    )
    expect(out.images).toEqual([{ url: "https://oss.test/soda.png", label: "青柠气泡水" }])
  })

  it("大声拦下:引用了名录里不存在的名字", async () => {
    const bad = { 分镜: [{ 出场角色: ["美杜莎"] }] }
    await expect(
      node("resolve_refs").execute(
        ctx({ inputs: { data: bad, catalog: roles }, config: castConfig }),
      ),
    ).rejects.toThrow("美杜莎")
  })

  it("大声拦下:条目存在但配置的图片字段未生产/未写回", async () => {
    const bad = { 分镜: [{ 出场角色: ["药老"] }] }
    await expect(
      node("resolve_refs").execute(
        ctx({ inputs: { data: bad, catalog: roles }, config: castConfig }),
      ),
    ).rejects.toThrow("药老")
  })

  it("音频字段缺失不致命:该条目只是不出现在 audios 里", async () => {
    const noVoice = roles.map((r) => (r.名字 === "纳兰嫣然" ? { ...r, 音色样本: null } : r))
    const out = await node("resolve_refs").execute(
      ctx({ inputs: { data: group, catalog: noVoice }, config: castConfig }),
    )
    expect(out.audios).toEqual([{ url: "https://oss.test/xy.mp3", label: "萧炎音色" }])
  })

  it("引用路径解析为空(如组未指定场景)则只透传,不报错", async () => {
    const out = await node("resolve_refs").execute(
      ctx({
        inputs: { data: { ...group, 场景: "" }, catalog: scenes, images: [{ url: "u", label: "x" }] },
        config: { refPath: "场景", imageField: "参考图" },
      }),
    )
    expect(out.images).toEqual([{ url: "u", label: "x" }])
  })

  it("未配置引用路径直接报错(配置错误要立刻暴露)", async () => {
    await expect(
      node("resolve_refs").execute(ctx({ inputs: { data: group, catalog: roles }, config: {} })),
    ).rejects.toThrow("引用路径")
  })
})

/* ---------------- 字段提取 extract(纯节点) ---------------- */

describe("content_input", () => {
  it("throws when no content object is bound", async () => {
    await expect(
      node("content_input").execute(ctx({ config: {}, nodeId: "c1" })),
    ).rejects.toThrow("未绑定")
  })

  it("outputs this node's resolved slice (keyed by nodeId)", async () => {
    const out = await node("content_input").execute(
      ctx({
        config: { contentObjectId: "obj1" },
        nodeId: "c1",
        inputParams: {
          [CONTENT_SLICE_KEY]: { c1: { title: "第一章" }, c2: { title: "别的" } },
        },
      }),
    )
    expect(out.output).toEqual({ title: "第一章" }) // 只拿自己那份,不串到 c2
  })

  it("passes through a null slice honestly instead of a fabricated stub", async () => {
    const out = await node("content_input").execute(
      ctx({
        config: { contentObjectId: "obj1" },
        nodeId: "c1",
        inputParams: { [CONTENT_SLICE_KEY]: { c1: null } },
      }),
    )
    expect(out.output).toBeNull()
  })

  it("throws when bound but its slice was not resolved (e.g. object deleted)", async () => {
    await expect(
      node("content_input").execute(
        ctx({
          config: { contentObjectId: "obj1" },
          nodeId: "c1",
          inputParams: { [CONTENT_SLICE_KEY]: {} },
        }),
      ),
    ).rejects.toThrow("未解析")
  })
})

/* ---------------- 引用素材 asset_image / asset_audio / asset_video ---------------- */

describe("asset reference nodes", () => {
  it("outputs this node's resolved asset slice, keyed by nodeId", async () => {
    const out = await node("asset_image").execute(
      ctx({
        config: { assetId: "a1" },
        nodeId: "n1",
        inputParams: {
          [ASSET_SLICE_KEY]: {
            n1: { url: "https://oss.test/hero.png", assetId: "a1", kind: "image" },
            n2: { url: "https://oss.test/other.png", assetId: "a2", kind: "image" },
          },
        },
      }),
    )
    // 只拿自己那份,不串到 n2
    expect(out.image).toEqual({ url: "https://oss.test/hero.png", assetId: "a1", kind: "image" })
  })

  it("throws when no asset is bound", async () => {
    await expect(
      node("asset_image").execute(ctx({ config: {}, nodeId: "n1" })),
    ).rejects.toThrow("未绑定")
  })

  it("throws when bound but its slice was not resolved (e.g. asset deleted)", async () => {
    await expect(
      node("asset_image").execute(
        ctx({
          config: { assetId: "a1" },
          nodeId: "n1",
          inputParams: { [ASSET_SLICE_KEY]: { n1: null } },
        }),
      ),
    ).rejects.toThrow("未解析")
  })

  it("audio and video variants output their own typed ports", async () => {
    const audio = await node("asset_audio").execute(
      ctx({
        config: { assetId: "a1" },
        nodeId: "n1",
        inputParams: { [ASSET_SLICE_KEY]: { n1: { url: "https://oss.test/v.mp3", assetId: "a1", kind: "audio" } } },
      }),
    )
    expect(audio.audio).toMatchObject({ url: "https://oss.test/v.mp3" })

    const video = await node("asset_video").execute(
      ctx({
        config: { assetId: "a2" },
        nodeId: "n1",
        inputParams: { [ASSET_SLICE_KEY]: { n1: { url: "https://oss.test/v.mp4", assetId: "a2", kind: "video" } } },
      }),
    )
    expect(video.video).toMatchObject({ url: "https://oss.test/v.mp4" })
  })

  it("declares one typed output and no inputs per kind", () => {
    expect(node("asset_image").inputs).toEqual([])
    expect(node("asset_image").outputs).toEqual([{ name: "image", type: "image" }])
    expect(node("asset_audio").outputs).toEqual([{ name: "audio", type: "audio" }])
    expect(node("asset_video").outputs).toEqual([{ name: "video", type: "video" }])
  })

  it("carries the prompt label (config.label) on the output so downstream can build @素材N mappings", async () => {
    const out = await node("asset_image").execute(
      ctx({
        config: { assetId: "a1", label: "萧炎" },
        nodeId: "n1",
        inputParams: {
          [ASSET_SLICE_KEY]: { n1: { url: "https://oss.test/xy.png", assetId: "a1", kind: "image" } },
        },
      }),
    )
    expect(out.image).toMatchObject({ url: "https://oss.test/xy.png", label: "萧炎" })
  })
})

describe("extract", () => {
  const data = {
    title: "深海之下",
    chapters: [
      { title: "第一章", summary: "潜水员发现发光洞穴" },
      { title: "第二章", summary: "洞穴深处的文明遗迹" },
    ],
  }

  it("extracts a nested field by dot path", async () => {
    const out = await node("extract").execute(
      ctx({ inputs: { data }, config: { path: "chapters.0.summary" } }),
    )
    expect(out.text).toBe("潜水员发现发光洞穴")
  })

  it("stringifies non-string values", async () => {
    const out = await node("extract").execute(
      ctx({ inputs: { data }, config: { path: "chapters.1" } }),
    )
    expect(out.text).toContain("洞穴深处的文明遗迹")
  })

  it("returns the whole JSON when path is empty", async () => {
    const out = await node("extract").execute(ctx({ inputs: { data } }))
    expect(out.text).toContain("深海之下")
  })

  it("fails loudly for a missing path", async () => {
    await expect(
      node("extract").execute(
        ctx({ inputs: { data }, config: { path: "chapters.9.title" } }),
      ),
    ).rejects.toThrow("chapters.9.title")
  })
})

/* ---------------- 编译微电影提示词 compile_film_prompt ---------------- */
describe("compile_film_prompt (real)", () => {
  const film = {
    visualBase: "IMAX 35mm",
    styleCore: "重型机甲电影",
    negativePrompt: "禁塑料质感",
    characters: [{ name: "铁锚哨兵", refTag: "@图片1" }],
    shotGroups: [
      { durationSec: 12, shots: [{ timecode: "00:00-00:04", action: "机甲抬钳", sound: "滚雷" }] },
    ],
  }

  it("按 groupIndex 把整份内容编译成一条提示词 + 时长(字符串)", async () => {
    const out = await node("compile_film_prompt").execute(
      ctx({ inputs: { content: film }, config: { groupIndex: 0 } }),
    )
    expect(out.prompt).toContain("【共享头】")
    expect(out.prompt).toContain("铁锚哨兵(参考@图片1)")
    expect(out.prompt).toContain("机甲抬钳")
    expect(out.prompt).toContain("【负面】禁塑料质感")
    expect(out.duration).toBe("12") // duration 输出为文本(喂给参考图生视频的 text 输入)
  })

  it("缺 content 输入 / 该组编译为空 → 报错(便于自愈)", async () => {
    await expect(
      node("compile_film_prompt").execute(ctx({ config: { groupIndex: 0 } })),
    ).rejects.toThrow("缺少内容输入")
    await expect(
      node("compile_film_prompt").execute(
        ctx({ inputs: { content: { shotGroups: [] } }, config: { groupIndex: 3 } }),
      ),
    ).rejects.toThrow("空提示词")
  })
})

/* ---------------- Interface(永真,不依赖 ai) ---------------- */

describe("interface (always real)", () => {
  it("fails loudly without a url", async () => {
    await expect(node("interface").execute(ctx())).rejects.toThrow("接口地址")
  })

  it("really calls the configured endpoint and returns its JSON", async () => {
    const fetchSpy = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.test/data")
      expect(init?.method).toBe("GET")
      return { ok: true, status: 200, json: async () => ({ hello: "world" }) }
    })
    vi.stubGlobal("fetch", fetchSpy)
    try {
      const out = await node("interface").execute(
        ctx({ config: { url: "https://api.test/data" } }),
      )
      expect(out.data).toEqual({ hello: "world" })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("surfaces HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 502, json: async () => null })),
    )
    try {
      await expect(
        node("interface").execute(ctx({ config: { url: "https://api.test/x" } })),
      ).rejects.toThrow("502")
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("shapes the response into the configured output schema", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ code: 0, data: "x", extra: "丢弃" }),
      })),
    )
    try {
      const out = await node("interface").execute(
        ctx({
          config: {
            url: "https://api.test/data",
            outputSchema: [
              { key: "code", type: "number", description: "" },
              { key: "data", type: "string", description: "" },
            ],
          },
        }),
      )
      // 只保留声明的字段,未声明的 extra 被丢掉
      expect(out.data).toEqual({ code: 0, data: "x" })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
