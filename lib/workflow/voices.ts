// 旁白音色表(生产形态用)。
//
// 这些是 doubao-seed-audio 的**真实预置音色 ID**,从 Evolink 官方音色列表抄来的:
// https://evolink.ai/docs/en/api-manual/audio-series/doubao-seed-audio/doubao-seed-audio-1-0-voices
//
// ⚠️ 和 lib/ai/voice-registry.ts 的区别:那份是早期为「TTS 节点」写的,里面的
// zh_male_narrator 之类是**猜的**(文件自己标注了「需校准」),而且它服务的那个节点
// 随旧引擎一起删了,现在没有活代码在用。这里不去改它,而是按两形态独立的原则
// 自建一份 —— 并且只收「适合讲故事」的旁白音色,不做大而全的目录。
//
// 选择标准:这类视频是**第二人称代入式讲述**,需要的是「朋友在平静地讲一段你的经历」,
// 不是播音腔、更不是配音演员的夸张情绪。所以优先收沉稳、少年感、克制的。

export interface VoiceOption {
  /// 供应商真实音色 ID(直接进 audio_references)
  id: string
  label: string
  /// 一句话:听感是什么样,什么时候用
  hint: string
}

export const NARRATOR_VOICES: VoiceOption[] = [
  {
    id: "ICL_uranus_zh_male_wennuanshaonian_tob",
    label: "温暖少年",
    hint: "年轻男声,温和不油。第二人称代入式故事的默认选择。",
  },
  {
    id: "zh_male_jieshuoxiaoming_uranus_bigtts",
    label: "沉稳解说",
    hint: "成年男声,清晰克制。偏解说腔,适合信息量大的内容。",
  },
  {
    id: "ICL_uranus_zh_male_ruyacaijun_tob",
    label: "清雅书生",
    hint: "斯文男声,语感干净。适合偏文学、慢节奏的叙述。",
  },
  {
    id: "zh_male_xuanyijieshuo_uranus_bigtts",
    label: "悬疑解说",
    hint: "带悬念的男声,节奏有起伏。适合反转 / 揭秘类。",
  },
  {
    id: "zh_male_baqiqingshu_uranus_bigtts",
    label: "成熟大叔",
    hint: "低沉有分量。适合回望视角、年代感强的内容。",
  },
  {
    id: "zh_female_vv_uranus_bigtts",
    label: "自然女声",
    hint: "女声,自然口语。主角是女生时用。",
  },
]

/// 默认音色 = 第一条。
export const DEFAULT_VOICE_ID = NARRATOR_VOICES[0].id

/// 未知/空的音色 ID 回落默认 —— 老文档里没有 voice 字段时走这条。
export function resolveNarratorVoice(id: unknown): string {
  return typeof id === "string" && NARRATOR_VOICES.some((v) => v.id === id) ? id : DEFAULT_VOICE_ID
}
