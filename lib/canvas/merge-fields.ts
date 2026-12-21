// 服务端按业务字段重放修改，数组、坐标和正文均作为完整值比较。
import { isDeepStrictEqual as equal } from "node:util"

export class EditConflict extends Error {
  // 携带最新目标，供调用方展示或重新编辑。
  constructor(readonly id: string, readonly field: string, readonly latest: unknown) {
    super(`目标 ${id} 的 ${field} 已变化`)
  }
}

// 仅在双方写入不同结果时拒绝，删除字段也属于一次写入。
export function mergeFields<T extends object>(id: string, base: T, local: T, remote: T, groups: string[][] = []): T {
  const result = { ...remote }
  const keys = new Set([...Object.keys(base), ...Object.keys(local)])
  for (const group of groups) {
    // 联动参数不能拼成双方都没选过的组合。
    const values = (item: T) => group.map(key => Reflect.get(item, key))
    if (!equal(values(base), values(local)) && !equal(values(base), values(remote)) &&
        !equal(values(local), values(remote))) throw new EditConflict(id, group.join("/"), remote)
  }
  for (const key of keys) {
    const before = Reflect.get(base, key)
    const next = Reflect.get(local, key)
    const current = Reflect.get(remote, key)
    if (equal(before, next) || equal(next, current)) continue
    if (!equal(before, current)) throw new EditConflict(id, key, remote)
    if (next === undefined) Reflect.deleteProperty(result, key)
    else Reflect.set(result, key, next)
  }
  return result
}
