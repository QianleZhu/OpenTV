// 计费装饰器:把一个 AiGateway 包一层,出图/出片**先扣积分再提交任务**,提交失败就退回。
//
// ## 为什么挂在网关上,不挂在各个调用点
// 花钱的入口有十来个(画布生成、脚本节点资产、工作流管线、节点预设、批量生视频……),
// 散着写扣费的话,下次加个新功能就会**静默地不计费**。这和「技巧种入挂错地方,
// 线上新工作区技巧库空了一轮」是同一个教训:挂在数据真正流过的那一层。
// 注册表里 gateway() 的返回值统一过这一层,所以新调用点自动就是计费的。
//
// ## 为什么是「先扣后调」
// 视频和图片的价格在调用前就完全确定(时长、画质、张数都是已知参数),不像文本要等
// token 数。所以不需要「冻结 → 结算」两段式:直接扣,失败退。少一个中间态就少一类对不上的账。
//
// ## 退款只覆盖「提交失败」
// 提交成功之后的失败(轮询超时、模型产出被拒)发生在别处,由那边拿 requestId 调
// refundCredits。这里只负责自己这一步。

import "server-only"

import type { AiGateway } from "@/lib/ai/gateway"
import { canonicalFromProviderId } from "@/lib/ai/model-registry"
import { downloadToTemp, readVideoDuration } from "@/lib/media/keyframes/ffmpeg"
import { uid } from "@/lib/uid"
import { currentBilling } from "./context"
import {
  UnpricedModelError,
  chargeForImage,
  chargeForVideo,
  linkTaskToCharge,
  refundCredits,
} from "./store"

/// 本次扣费的凭据。调用方拿着 requestId,后续失败时可以退回
export type BillingReceipt = { requestId: string; credits: number }

/// 最近一次扣费的凭据(按 taskId 索引)。轮询失败时用 taskId 找回来退款 ——
/// 调用点不用改签名就能退。
///
/// ⚠️ 这只是**同一进程内的快捷路径**。真正的凭据落在流水的 detail.taskId 上
/// (见 linkTaskToCharge),因为退款可能发生在进程重启之后 ——
/// 孤儿任务对账存在的理由就是「那次请求死了」。跨进程退款走 refundByTaskId。
const receipts = new Map<string, BillingReceipt>()

export function receiptForTask(taskId: string): BillingReceipt | undefined {
  return receipts.get(taskId)
}

/// 任务结束后清掉,别让这个 Map 无限长
export function dropReceipt(taskId: string): void {
  receipts.delete(taskId)
}

/// 读取实际参考视频时长后再按上游路由报价，失败时还没有扣积分。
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

/// 为生成网关统一扣费并记录任务退款凭据。
export function withBilling(inner: AiGateway): AiGateway {
  return {
    ...inner,

    async createImageTask(params) {
      const billing = currentBilling()
      // 不在计费上下文里(脚本/集成测试)才放行;正常请求一律计费
      if (!billing) return inner.createImageTask(params)

      // 网关收到的是**供应商** ID,价目表按规范 ID 建索引,得换回来
      const modelId = canonicalFromProviderId("image", params.model ?? "")
      if (!modelId) throw new UnpricedModelError(params.model ?? "(未指定)")

      const requestId = `img_${uid()}`
      const { quote, ledgerId } = await chargeForImage({
        userId: billing.userId,
        projectId: billing.projectId,
        modelId,
        count: 1,
        tier: params.resolution,
        refImages: params.imageUrls?.length ?? 0,
        requestId,
      })
      try {
        const taskId = await inner.createImageTask(params)
        receipts.set(taskId, { requestId, credits: quote.credits })
        // 凭据落库,才能在进程重启后仍退得掉(失败不影响出图,只记日志)
        await linkTaskToCharge(ledgerId, taskId).catch((e) =>
          console.error("[credits] 记录 taskId 失败,该任务失败后可能退不了款", e),
        )
        return taskId
      } catch (e) {
        await refundCredits(requestId) // 任务都没提交出去,这笔必须退
        throw e
      }
    },

    async createVideoTask(params) {
      const billing = currentBilling()
      if (!billing) return inner.createVideoTask(params)

      const modelId = canonicalFromProviderId("video", params.model ?? "")
      if (!modelId) throw new UnpricedModelError(params.model ?? "(未指定)")

      const requestId = `vid_${uid()}`
      const { quote, ledgerId } = await chargeForVideo({
        userId: billing.userId,
        projectId: billing.projectId,
        modelId,
        durationSec: params.durationSec ?? 0,
        quality: params.quality,
        refImages: params.imageUrls?.length ?? 0,
        refVideoSeconds: params.videoUrls?.length ? await totalReferenceSeconds(params.videoUrls) : 0,
        requestId,
      })
      try {
        const taskId = await inner.createVideoTask(params)
        receipts.set(taskId, { requestId, credits: quote.credits })
        await linkTaskToCharge(ledgerId, taskId).catch((e) =>
          console.error("[credits] 记录 taskId 失败,该任务失败后可能退不了款", e),
        )
        return taskId
      } catch (e) {
        await refundCredits(requestId)
        throw e
      }
    },

    // 轮询失败 = 钱花了没拿到东西,退。成功就把凭据丢掉
    async pollTask(taskId, options) {
      try {
        const urls = await inner.pollTask(taskId, options)
        dropReceipt(taskId)
        return urls
      } catch (e) {
        const receipt = receipts.get(taskId)
        if (receipt) {
          await refundCredits(receipt.requestId)
          receipts.delete(taskId)
        }
        throw e
      }
    },
  }
}
