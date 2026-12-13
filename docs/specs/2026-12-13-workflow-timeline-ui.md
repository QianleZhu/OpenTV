# 生产工作流 · 时间轴界面

2026-12-13 · 阶段二

![OpenTV 多轨时间轴前端展示图](../images/workflow-timeline-ui.png)

左栏贯穿工作区全高，保留集列表、制作对话和素材入口。中栏上方预览成片，右栏上方可切换片段属性和节目设定。时间轴横跨中右两栏下方，拖动上沿调整高度。收起左栏后，时间轴扩展到工作区全宽，并保留当前播放位置和选中片段。

图中播放头停在 `00:00:08:12`。上层画面轨的口播在右下角叠加，主画面和人声同时选中，可在同一帧分割。左栏展示 Agent 为第三幕生成的新素材，用户可以预览并确认替换，沿用该幕的切点。

轨道行为见[阶段一 · 多轨道剪辑需求](2026-12-13-workflow-timeline-requirements.md)。工作区布局参考 [OpenChatCut 编辑器](https://github.com/jeongpiano/openchatcut/blob/main/src/editor/EditorWorkspaceView.tsx#L48-L99)。
