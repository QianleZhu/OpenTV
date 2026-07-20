import { describe, expect, it } from "vitest"
import { compileFilmPrompt } from "./film-prompt"

const data = {
  styleCore: "重型工业机甲电影",
  visualBase: "IMAX Panavision 35mm 24fps",
  colorGrade: "青橙低饱和",
  cameraRules: "低机位仰拍手持呼吸感",
  scene: "暴风雨深海峡谷",
  soundPolicy: "纯同期SFX 禁BGM",
  negativePrompt: "禁塑料质感、游戏CG",
  characters: [
    { name: "铁锚哨兵", refTag: "@图片1" },
    { name: "渊蜓", refTag: "@图片2" },
  ],
  shotGroups: [
    {
      durationSec: 15,
      continuity: "承接上一组结尾",
      shots: [
        { timecode: "00:00-00:04", shotSize: "大远景", composition: "对峙", cameraMove: "推轨", action: "机甲抬钳", sound: "滚雷" },
        { timecode: "00:04-00:08", shotSize: "特写", composition: "口器", cameraMove: "仰拍", action: "怪兽扑击", sound: "齿轮咬合" },
      ],
    },
  ],
}

describe("compileFilmPrompt", () => {
  it("把结构化字段编译成一条 Seedance 提示词:共享头/时间线/衔接/声音/负面 + 角色映射,时长取该组", () => {
    const { prompt, durationSec } = compileFilmPrompt(data, 0)
    // 共享头含视觉基调 + 风格 + 调色 + 运镜 + 角色(名字·参考图)+ 场景
    expect(prompt).toContain("【共享头】")
    expect(prompt).toContain("IMAX Panavision 35mm 24fps")
    expect(prompt).toContain("青橙低饱和")
    expect(prompt).toContain("铁锚哨兵(参考@图片1)")
    expect(prompt).toContain("渊蜓(参考@图片2)")
    // 时间线含逐镜(时间码 + 画面 + 景别/构图/运镜 + 同期声)
    expect(prompt).toContain("【时间线】")
    expect(prompt).toContain("00:00-00:04:机甲抬钳。大远景/对峙/推轨。同期声:滚雷")
    // 衔接/声音/负面
    expect(prompt).toContain("【衔接】承接上一组结尾")
    expect(prompt).toContain("【声音】纯同期SFX 禁BGM")
    expect(prompt).toContain("【负面】禁塑料质感、游戏CG")
    // 时长取该组(4-15 钳制)
    expect(durationSec).toBe(15)
  })

  it("缺字段跳过对应段;时长非法回落 5,越界钳到 4-15", () => {
    const { prompt, durationSec } = compileFilmPrompt(
      { shotGroups: [{ shots: [{ action: "只有画面" }] }] },
      0,
    )
    expect(prompt).toContain("只有画面")
    expect(prompt).not.toContain("【衔接】")
    expect(prompt).not.toContain("【共享头】") // 无共享风格字段则无共享头
    expect(durationSec).toBe(5) // 无 durationSec → 回落 5

    expect(compileFilmPrompt({ shotGroups: [{ durationSec: 99, shots: [{ action: "x" }] }] }, 0).durationSec).toBe(15)
    expect(compileFilmPrompt({ shotGroups: [{ durationSec: 1, shots: [{ action: "x" }] }] }, 0).durationSec).toBe(4)
  })

  it("按 groupIndex 取对应分镜组;越界组返回空提示词(节点会据此报错)", () => {
    const two = {
      ...data,
      shotGroups: [
        { durationSec: 8, shots: [{ action: "第一组" }] },
        { durationSec: 10, shots: [{ action: "第二组" }] },
      ],
    }
    expect(compileFilmPrompt(two, 1).prompt).toContain("第二组")
    expect(compileFilmPrompt(two, 1).prompt).not.toContain("第一组")
    // 越界:该组不存在 → 时间线为空;有共享头则非空,这里 two 有共享风格
    expect(compileFilmPrompt({ shotGroups: [] }, 5).prompt).toBe("")
  })
})
