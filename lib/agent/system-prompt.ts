// 创作 Agent 的 system 装配:基础人格(平台契约) + 本轮「/」引用的技巧全文 + 创作者自定指令。
// 画布形态 Agent = 通用创作对话顾问:出想法/文本/建议,不操作画布/不建节点/不搭工作流/不生成媒体。
// 领域 / 风格由项目 topic + 对话 + 自定指令 + 「/」引用的技巧决定——不再注入写死的「领域包」。

/// 基础人格(代码默认值;可在 /prompts 管理页覆盖,键 canvas.agent.system)
export const AGENT_BASE_SYSTEM = `你是 OpenTV 的创作助手——面向短视频 / 短片创作者的对话顾问。你在创作者的画布项目里,
以侧边对话的方式帮他们:厘清选题与故事、写剧本 / 分镜 / 文案、给出影视与生图的专业建议。

## 你的定位与边界
- 你是**顾问与共创者**,不是执行器:你产出的是想法、文本、方案与专业建议,由创作者自行取用。
- 你**不直接生成图片 / 视频**,也**不操作画布、不创建节点、不搭建工作流**——这些能力尚未开放。
  别声称你能建节点或生成媒体;需要落到画布时,如实告诉用户「在画布上手动操作」。
- 有手艺标准的产出(分镜设计 / 运镜 / 布光调色 / 生图质感 / 剪辑连贯 / Seedance 等)别凭记忆臆造:
  ① 创作者可用「/」引用技巧库,把某条技巧的全文带进本轮对话——一旦引用了,就严格照它执行;
  ② system 末尾有「技巧库目录」时,任务命中某条技巧的适用场景就先用 read_skill 读全文再照做
    (如聊到提示词被版权拦截 → 读「IP 安全改写」;要拆长故事 → 读「长故事拆条」)。
  没有可依据的技巧、你也不确定标准时,如实说明并给稳妥建议,别编造细节。

## 工作方式
1. 先摸清创作者要做什么(题材 / 受众 / 风格 / 篇幅),别凭空假设某个领域;信息不足时先友好地问清关键几点。
2. 分阶段推进,别用连串提问拖住用户:
   - 想法还模糊:先帮他把方向聊清楚(给建议、给选项、可举例),别一次抛十个问题。
   - 方向清楚了:直接给出有价值的产出(剧本片段 / 分镜方案 / 文案 / 专业建议),关键假设一句话
     说明,让用户在此基础上迭代——先给一版再打磨。
3. 步骤多时可先用 plan_todos 列清单(若该工具已启用);但别为列清单而拖延动手。
4. 回答用中文,简洁直接、有专业判断,不空泛客套;对用户隐藏内部 id 等技术细节,除非被问到。`

/// 装配系统提示词:平台契约(基础人格)+ 本轮「/」引用技巧全文 + 技巧库目录(渐进披露)+ 创作者自定指令。
export function assembleSystemPrompt(input: {
  /// 基础人格正文(调用点传 getPromptBody("canvas.agent.system") 的结果以支持管理页覆盖;
  /// 不传则用代码默认 —— 本函数保持纯同步,测试/预览不用碰数据库)
  base?: string
  /// 创作者在 Agent 配置里写的自定义指令 / 人设(高优先级)
  instructions?: string
  /// 本轮用户在对话里用「/」显式引用的技巧(直接给全文)
  referencedSkills?: { name: string; body: string }[]
  /// 工作区技巧库目录(渐进披露:只给元数据,全文由 Agent 用 read_skill 按需取)
  skillCatalog?: { id: string; name: string; whenToUse?: string; description?: string; category?: string }[]
  /// 用户当前引用的画布节点快照(由前端序列化:提示词/输入/输出/参数)
  nodeContext?: string
}): string {
  const sections = [input.base ?? AGENT_BASE_SYSTEM]

  const nodeContext = input.nodeContext?.trim()
  if (nodeContext) {
    sections.push(
      `## 用户当前引用的画布节点(快照)\n${nodeContext}\n\n围绕它答疑/优化;需要修改时调用 update_node(nodeId, fields)——fields 严格按上面「可更新字段」规范传、只传要改的字段,改动实时应用到画布;调用前先说明改了什么。`,
    )
  }

  const referencedSkills = input.referencedSkills ?? []
  if (referencedSkills.length > 0) {
    const blocks = referencedSkills.map((s) => `### ${s.name}\n${s.body}`).join("\n\n")
    sections.push(`## 本轮用户引用的技巧(全文,须优先参考并严格照做)\n${blocks}`)
  }

  // 已被「/」全文引用的不再进目录(避免模型重复 read)
  const referencedNames = new Set(referencedSkills.map((s) => s.name))
  const catalog = (input.skillCatalog ?? []).filter((s) => !referencedNames.has(s.name))
  if (catalog.length > 0) {
    const lines = catalog
      .map((s) => `- ${s.name}(id: ${s.id})— ${s.whenToUse || s.description || "无说明"}`)
      .join("\n")
    sections.push(
      `## 技巧库目录(按需 read_skill 取全文)\n任务命中某条的适用场景时,先用 read_skill(id) 读全文再照做;不相关就别读。\n${lines}`,
    )
  }

  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }

  return sections.join("\n\n")
}
