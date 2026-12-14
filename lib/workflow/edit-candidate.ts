// Agent 提出新增或替换素材，应用由剪辑工作区确认。
export type CandidateRequest = { toolCallId?: string; follow?: "video" | "review"; followPrompt?: string; clipId?: string; audioTrack?: "music" | "voice"; subtitleIds?: string[]; prompt: string }
export type EditCandidate = { sourceUrl?: string; clipId?: string; audioTrack?: "music" | "voice"; kind: "image" | "audio" | "video"; url: string; name: string; spokenText?: string; subtitleText?: string; durationSec?: number; sourceFrames?: number }

// 字幕提案保留原文，防止覆盖提出建议后的手改。
export type SubtitleProposal = { clipId: string; original: string; text: string }
