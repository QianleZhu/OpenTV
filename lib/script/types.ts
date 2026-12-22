// 脚本节点的核心数据类型(跨 客户端节点/工作台/服务端生成 共用,故独立于 "use client" 组件)。

export type AssetKind = "character" | "scene" | "prop"

/// 景别枚举(由远及近 + 人物取景),AI 输出与 UI 下拉共用。
export const SHOT_SIZES = [
  "大远景",
  "远景",
  "全景",
  "中远景",
  "中景",
  "中近景",
  "近景",
  "特写",
  "大特写",
  "头肩景",
  "半身景",
  "全身景",
] as const
export type ShotSize = (typeof SHOT_SIZES)[number]

/// 资产:人物 / 场景 / 道具。name 是规范名(镜头描述里逐字引用 + 高亮),后续据此生成定妆/场景图。
// 角色身份下保留多套造型，每套造型可以独立选图或由镜头固定旧版。
export type Appearance = {
  id: string
  name: string
  selectedId: string
  versions: { id: string; url: string }[]
}

export type ScriptAsset = {
  appearances?: Appearance[]
  defaultAppearanceId?: string
  sceneAppearances?: Record<string, string>
  id: string
  kind: AssetKind
  name: string
  description?: string
  imagePrompt?: string // 生图提示词(LangGraph 生成,阶段2 用它 AI 生图)
  imageUrl?: string // 阶段2 生成/上传的定妆/场景图
  /// 生成中标记(ISO 时间,服务端在生成路由开头写入、结束清除)。
  /// 生成状态必须持久化:客户端内存的 busy 一刷新就没,用户会误以为丢了再点一次(重复扣钱)。
  /// 判「是否还在生成」用 lib/script/generating.ts 的 isGenerating(带过期窗口,防服务端崩溃后卡死)。
  generatingAt?: string | null
  /// 供应商任务 ID(任务创建后立刻持久化)。有它,提交请求死了(热重载/断连)也能
  /// 走 /storyboard/resolve 问到任务真实状态 —— 完成收结果、失败清标记,不用干等窗口过期。
  generatingTaskId?: string | null
}

/// 分镜:一条镜头(与工作台表格列对应)。最终提示词在阶段3 合成(两段:分镜图 + 视频运动)。
/// duration 受 Seedance 约束:4–15 秒;段内更细的动作切换写进 videoPrompt 的时间分段。
export type Shot = {
  /// 关联的场景资产 ID（指向 kind === "scene" 的 ScriptAsset.id），供角色按场景切换默认造型。
  sceneId?: string
  characters?: { characterId: string; appearanceId: string; versionId?: string }[]
  id: string
  duration?: number // 秒(4–15,Seedance 约束)
  scene?: string // 画面描述
  shotSize?: string // 景别
  mood?: string // 光影氛围
  dialogue?: string // 对白·旁白
  sfx?: string // 音效
  camera?: string // 运镜
  /// @deprecated 旧的单条提示词字段,已被 imagePrompt/videoPrompt 取代
  prompt?: string
  imagePrompt?: string // 分镜图提示词(首帧生图,@资产引用 + 视觉风格块)
  videoPrompt?: string // 视频运动提示词(出场/背景 + 参考图规则 + 时间分段描述)
  frameUrl?: string // 生成的分镜图(阶段3 后,分镜图组)
  videoUrl?: string // 生成的分镜视频(Seedance,分镜视频组)
  /// 生成中标记(同 ScriptAsset.generatingAt 的约定;图和视频各一份,可同时在跑)
  frameGeneratingAt?: string | null
  videoGeneratingAt?: string | null
  /// 供应商任务 ID(同 ScriptAsset.generatingTaskId 的约定)
  frameTaskId?: string | null
  videoTaskId?: string | null
}

/// 脚本节点的内部状态(存进 node.data)。
/// 注:分镜生成结果(story/shots/assets/stage/status)已改为存 Storyboard 表(见 StoryboardRecord),
/// 不再放 node.data;node.data 现只留 model 等节点级配置 + 工作台按 record 渲染。
/// 每步引用的技巧(来自 DB 技巧库 PromptSkill):在 ScriptData 里存「id 数组」,
/// 生成时路由把 id 换成 body 再注入。四步 = 脚本(资产)/ 分镜 / 生图 / 合成(最终提示词)。
export type StepSkills = {
  script?: string[]
  shots?: string[]
  image?: string[]
  compose?: string[]
}

export type ScriptData = {
  story?: string
  model?: string // 规范模型 ID
  style?: string // 风格包 id(StylePack),默认 cinematic
  skills?: StepSkills // 每步选中的技巧 id(用户可调,DB 技巧库)
  stage?: 1 | 2 | 3
  shots?: Shot[]
  assets?: ScriptAsset[]
}

export type StoryboardStatus = "running" | "done" | "error"

/// 脚本节点分镜生成的持久化记录(Storyboard 表投影,供节点/工作台读)。
export type StoryboardRecord = {
  status: StoryboardStatus
  story: string
  instruction: string | null // 组合框里的提示词(指令),重新打开时回填输入框
  model: string | null
  stage: number // 1 / 2 / 3
  shots: Shot[]
  assets: ScriptAsset[]
  error: string | null
  updatedAt?: string
}
