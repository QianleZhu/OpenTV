import { z } from "zod"

const id = z.string().min(1)
const node = z.looseObject({
  id, position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.string(), z.unknown()), type: id.optional(), parentId: id.optional(),
})
const edge = z.looseObject({ id, source: id, target: id })

/// 同一批内每条记录只有一个最终操作。
function changes<T extends typeof node | typeof edge>(item: T) {
  return z.object({ upsert: z.array(item), remove: z.array(id), order: z.array(id).optional() })
    .refine(value => {
      const keys = [...value.remove, ...value.upsert.map(record => record.id)]
      return new Set(keys).size === keys.length
    })
}

export const batchSchema = z.object({
  batchId: id, baseVersion: z.iso.datetime().nullable(),
  nodes: changes(node), edges: changes(edge),
})
