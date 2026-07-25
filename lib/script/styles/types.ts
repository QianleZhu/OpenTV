// 可插拔「风格包」(StylePack):一种画风 = 一套专业手艺 + 各步的 few-shot 金样例。
// 显式选择(默认 cinematic),不做意图识别自动判断。加一个风格 = 加一个文件 + 注册表登记一行。
// 风格包的手艺 + 样例会「追加」到各步基础提示词之后(基础提示词只管角色/结构/schema)。

export type FewShot = { input: string; output: string }

export type StylePack = {
  id: string
  label: string
  description?: string
  /// 全局基调,注入 提炼资产 / 分镜 两步
  tone?: string
  /// 分镜的风格手艺(镜头/光影/克制原则),注入 SHOT 步
  shotCraft?: string
  /// 设定图的风格手艺(材质/光影/画风),注入 资产生图提示词 步
  assetImageCraft?: string
  /// 阶段3 最终镜头提示词的风格手艺(单镜电影感等)
  composeCraft?: string
  /// 各步 few-shot 金样例(质量核心)——同一风格下的示例,让输出格式+口吻+画风都稳
  examples?: {
    assets?: FewShot[] // 剧本片段 → 资产 JSON
    shots?: FewShot[] // 剧本+资产 → 分镜 JSON
    assetImage?: FewShot[] // 资产 → 生图提示词
    compose?: FewShot[] // 镜头+资产 → 最终提示词
  }
}
