// Agent 只提出替换素材，应用由剪辑工作区确认。
export type CandidateRequest = { clipId: string; prompt: string }
export type EditCandidate = { clipId: string; kind: "image" | "audio"; url: string; name: string; sourceFrames?: number }
