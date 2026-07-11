# Inspira · 真实 AI 接入(Evolink Adapter)设计

> 状态:已批准
> 日期:2026-07-11
> 范围:Evolink 中转站客户端 + 文案/生图两个节点的真执行器 + 桩回落机制。
> 关联:[2026-07-11-workflow-engine-design.md](./2026-07-11-workflow-engine-design.md)(引擎与桩执行器)。

---

## 1. 决策

| # | 决策 |
|---|---|
| D1 | 供应商走 **Evolink 中转站**(OpenAI 兼容),一个客户端覆盖文本/图像/视频/TTS |
| D2 | 本轮只接**文案(chat completions,同步)与生图(gpt-image-2,异步任务轮询)**——两种调用模式各打通一个样板;视频/TTS 是异步模式的机械复制,下轮跟进 |
| D3 | **桩回落**:未配 `EVOLINK_API_KEY` 或该节点类型无真执行器时回落桩——开发/演示不被 key 阻塞 |
| D4 | 产物暂存 **Evolink 返回的远程 URL**(RunStep.output);下载转存 OSS 是下一轮(产物持久化)的活 |

## 2. Evolink API 形状(已从官方文档确认)

- 认证:`Authorization: Bearer $EVOLINK_API_KEY`;基址 `https://api.evolink.ai`
- **chat**:`POST /v1/chat/completions`,OpenAI 格式,同步返回 `choices[0].message.content`
- **生图**:`POST /v1/images/generations`(model=gpt-image-2, prompt, size 像素格式, quality: low/medium/high)
  → 返回 `{ id: task-..., status: "pending" }`
- **任务轮询**:`GET /v1/tasks/{task_id}` → `status: pending|processing|completed|failed`,
  完成时图片 URL 在 `results: string[]`;失败时 `error.message`

## 3. 模块

### `lib/ai/evolink.ts`(客户端,fetch 可注入)

```
chatComplete({ messages, model?, temperature? })  → string(assistant 文本)
createImageTask({ prompt, size?, quality? })       → taskId
getTask(taskId)                                    → { status, progress, results?, error? }
pollTask(taskId, { intervalMs=3000, timeoutMs=180000 }) → results(失败/超时抛错)
```

环境变量:`EVOLINK_API_KEY`(必需)、`EVOLINK_BASE_URL`(默认官方)、
`EVOLINK_CHAT_MODEL`(默认 gpt-5.1)。写入 `.env.example`。

### `lib/workflow/engine/real-executors.ts`

- **script**:system 提示词(短视频文案写手,80-150 字)+ spec(主题/角度/角色)+
  `config.style`(旁白/对话/解说)→ chatComplete → `{ text }`
- **generate_image**:`inputs.prompt` → createImageTask(size 直传像素格式;
  quality 映射 standard→medium、hd→high)→ pollTask → `{ image: { url, size, model } }`

### `lib/workflow/engine/execute-node.ts`(选择器)

```
hasRealExecutor(type) && EVOLINK_API_KEY 已配 → 真执行器
否则 → executeNodeStub(桩)
```

引擎 `executor.ts` 的默认 execute 改指到这里;测试注入 execute 的路径不受影响。
真执行器路径下**跳过桩的模拟延时**(真调用自带耗时)。

## 4. 前端适配

抽屉「运行结果」的图片预览放宽判定:端口名为 image/cover 且值带 http(s) URL 即预览
(Evolink 结果 URL 可能无扩展名)。

## 5. 边界(本次不做)

视频/TTS/Agent/Interface 真执行器、产物转存 OSS、按组织计费扣点、
模型选择 UI(节点配置里选模型)、回调模式(callback_url,轮询够用)。

## 6. 测试与验收

- 客户端单测(假 fetch):chat 解析、任务提交、轮询直到完成、failed/超时抛错、缺 key 报错
- 真执行器单测(假客户端):提示词组装、config 映射、输出形状
- 全量门禁 + 手动 smoke:配真 key 跑种子图,文案节点吐真文案、生图节点出真图;
  拔掉 key 回落桩照常可跑
