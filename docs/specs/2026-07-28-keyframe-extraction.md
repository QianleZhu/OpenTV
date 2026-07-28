# 视频关键帧抽取(基础设施服务)

2026-07-28 · 状态:已实现(`lib/media/keyframes/`)

## 1. 背景与目标

多处能力需要"把视频变成少量代表性图片":

- **Agent 视觉理解**:GPT/Claude 不支持视频输入,引用视频节点时需抽帧作视觉附件(Gemini 可整段喂视频,不走本服务)
- 后续:封面挑选、视频「解析」、片段检索

**为什么不用固定间隔抽帧**:AI 生成的分镜视频(Seedance,4–15s 一镜到底)动作连续,固定间隔抽出的相邻帧高度相似——信息重复、浪费视觉 token。目标是抽出**信息量大、彼此差异最大**的 K 帧。

**为什么不用 ffmpeg 场景检测**(`select='gt(scene,T)'`):它挑"画面突变"帧,依赖剪辑点;我们的素材单镜无剪辑,场景分数普遍过低,常一帧都出不来。适合多镜成片,不适合本项目主场景。

**为什么暂不用 ML**(CLIP 嵌入多样性 / TransNetV2 / Katna):语义级质量上限更高,但要 Python 服务或 ONNX 推理;对 4–15s 单镜素材,相对方案②边际收益小。列为升级路径(见 §6)。

## 2. 算法(方案②:密集候选 + 感知哈希最大差异采样)

```
视频 ──ffmpeg fps=2 抽样(仅取候选,非结果)──▶ ~20-30 张候选帧(640w JPEG)
        │
        ├─ dHash:9×8 灰度差值哈希 → 64bit 感知指纹(视觉差异 ≈ 汉明距离)
        └─ 锐度:拉普拉斯卷积方差(运动模糊帧显著偏低)
        │
        ▼
① 糊帧过滤:锐度 < 中位数×0.5 剔除(保底 ≥ 目标数,按锐度补足)
② 最远点采样:首帧必选(定场构图)→ 每次选「与已选集合最小汉明距离最大」的帧
③ 近重复早停:最优候选差异 < minHamming(默认 5/64)→ 停止,不硬凑数量
        │
        ▼
K 帧(默认 4,按时间序,带 timestampSec)
```

关键性质:**最远点采样直接最大化所选帧间的最小视觉距离**——"彼此相差最大"不是启发式副产品,而是优化目标本身。这是 Katna 等经典关键帧库核心思路(候选池 + 多样性选择)的轻量实现。

## 3. 目录结构(基础设施分层,业务不触内部模块)

```
lib/media/keyframes/
  index.ts        门面:extractKeyframes(file) / extractKeyframesFromUrl(url)
  types.ts        类型与默认参数(count=4, candidateFps=2, maxWidth=640, minHamming=5)
  ffmpeg.ts       候选帧提取(spawn ffmpeg-static 进程外)+ 远程视频临时落盘
  hash.ts         dHash 感知指纹 / 汉明距离 / 拉普拉斯锐度(sharp)
  sampling.ts     糊帧过滤 + 最远点采样(纯函数,单测覆盖)
  keyframes.test.ts  算法层单测(合成图,不触 ffmpeg/网络)
```

**边界**:本服务只管「视频 → 帧 Buffer + 时间戳」。鉴权、OSS 上传、落库是调用方(业务适配层)的责任。服务端专用(child_process/sharp),不得进客户端 bundle。

## 4. 对外接口

### 基础设施(服务端直调)

```ts
import { extractKeyframesFromUrl } from "@/lib/media/keyframes"
const frames = await extractKeyframesFromUrl(videoUrl, { count: 4 })
// → [{ buffer: Buffer(JPEG), timestampSec: number }, …]  按时间升序;可能少于 count(早停)
```

### HTTP(业务适配层)

```
POST /api/projects/[projectId]/keyframes
body: { videoUrl: string, count?: number (1-8, 默认 4) }
→ { frames: [{ url, timestampSec }] }   // 帧图传 OSS public-read;未配 OSS 退化 dataURL
```

## 5. 参数调优

| 参数 | 默认 | 说明 |
|---|---|---|
| `count` | 4 | 目标帧数;视觉 LLM 附件 3–5 张性价比最高 |
| `candidateFps` | 2 | 候选密度;快剪/高速动作素材可提到 3–4(成本线性上升) |
| `maxWidth` | 640 | 候选帧宽度;只影响指纹与产出帧的分辨率 |
| `minHamming` | 5 | 早停阈值(0–64);调大→更宁缺毋滥,0→总是凑满 count |

性能:10s 视频(720p)全流程约 1–2s(下载另计);瓶颈在 ffmpeg 解码,哈希/采样为毫秒级。

## 6. 升级路径(接口不变,内部替换)

1. **语义级多样性**:dHash → CLIP 嵌入(ONNX runtime 或 API),距离从汉明换余弦;`sampling.ts` 的最远点采样逻辑原样复用
2. **多镜成片**:候选阶段叠加 ffmpeg 场景分数(`select='gt(scene,T)'` 的打分作为加权),镜头边界帧优先
3. **长视频**:TransNetV2 镜头切分 → 每镜内部再跑本算法

## 7. 运维注意

- `ffmpeg-static`:npm 安装时按平台下载二进制(~70MB);CI/部署环境需允许 postinstall 下载,或改用系统 ffmpeg(改 `ffmpeg.ts` 一行)
- 临时文件:候选帧与下载视频均在 `os.tmpdir()` 下随机目录,finally 清理
- 路由 `maxDuration=120`;超长视频(>2min)应先限制或异步化
