// 图片和视频由供应商接受任务后再结算站内积分，失败时按任务 ID 退回实扣积分。

import "server-only"

import { ProviderTaskFailed, type AiGateway } from "@/lib/ai/gateway"
import { canonicalFromProviderId } from "@/lib/ai/model-registry"
import { downloadToTemp, readVideoDuration } from "@/lib/media/keyframes/ffmpeg"
import { currentBilling } from "./context"
import { chargeForImage, chargeForVideo, refundByTaskId, UnpricedModelError } from "./store"

/// 读取参考视频时长供站内视频报价使用。
async function totalReferenceSeconds(urls: string[]): Promise<number> {
  let total = 0
  for (const url of urls) {
    const source = await downloadToTemp(url)
    try {
      total += await readVideoDuration(source.path)
    } finally {
      await source.cleanup()
    }
  }
  return total
}

/// 在生成网关统一记账，保证结算问题不会覆盖供应商的结果。
export function withBilling(inner: AiGateway): AiGateway {
  return {
    ...inner,

    // 先向供应商提交图片任务，收到任务 ID 后按站内价格结算。
    async createImageTask(params) {
      const context = currentBilling()
      await context?.beforeSubmit?.()
      const taskId = await inner.createImageTask(params)
      if (!context) return taskId
      await context.onAccepted?.(taskId)
      const billing = { userId: context.userId, projectId: context.projectId }

      try {
        const modelId = canonicalFromProviderId("image", params.model ?? "")
        if (!modelId) throw new UnpricedModelError(params.model ?? "(未指定)")
        await chargeForImage({
          ...billing,
          modelId,
          count: 1,
          tier: params.resolution,
          refImages: params.imageUrls?.length ?? 0,
          requestId: `img_${taskId}`,
          taskId,
        })
      } catch (error) {
        console.error("[credits] 图片任务结算失败", taskId, error)
      }
      return taskId
    },

    // 先向供应商提交视频任务，再读取计价用的参考素材时长。
    async createVideoTask(params) {
      const context = currentBilling()
      await context?.beforeSubmit?.()
      const taskId = await inner.createVideoTask(params)
      if (!context) return taskId
      await context.onAccepted?.(taskId)
      const billing = { userId: context.userId, projectId: context.projectId }

      try {
        const modelId = canonicalFromProviderId("video", params.model ?? "")
        if (!modelId) throw new UnpricedModelError(params.model ?? "(未指定)")
        await chargeForVideo({
          ...billing,
          modelId,
          durationSec: params.durationSec ?? 0,
          quality: params.quality,
          refImages: params.imageUrls?.length ?? 0,
          refVideoSeconds: await totalReferenceSeconds(params.videoUrls ?? []),
          requestId: `vid_${taskId}`,
          taskId,
        })
      } catch (error) {
        console.error("[credits] 视频任务结算失败", taskId, error)
      }
      return taskId
    },

    // 流水含任务 ID，进程重启后也能退回实际扣掉的积分。
    async pollTask(taskId, options) {
      try {
        return await inner.pollTask(taskId, options)
      } catch (error) {
        if (error instanceof ProviderTaskFailed && currentBilling()) {
          await refundByTaskId(taskId).catch((refundError) =>
            console.error("[credits] 任务退款失败", taskId, refundError),
          )
        }
        throw error
      }
    },
  }
}
