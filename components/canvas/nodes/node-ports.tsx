"use client"

// 节点连接端点(共享):左侧「入」、右侧「出」。做成节点外侧的小圆球,明显、好点、易吸附。
// 需放在「不裁剪」的外层容器里(圆球一半在节点外),配合画布 connectionRadius 靠近吸附。

import { Handle, Position } from "@xyflow/react"
import { Plus } from "lucide-react"

// input=false 用于「源」节点(如文本节点:只出不进)
export function NodePorts({ input = true, output = true }: { input?: boolean; output?: boolean }) {
  return (
    <>
      {input && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-3.5 !w-3.5 !rounded-full !border !border-border !bg-card !shadow-sm transition-colors hover:!border-vermilion"
        />
      )}
      {output && (
        <Handle
          type="source"
          position={Position.Right}
          className="!flex !h-5 !w-5 !items-center !justify-center !rounded-full !border !border-border !bg-card !shadow-sm transition-colors hover:!border-vermilion"
        >
          <Plus className="pointer-events-none h-3 w-3 text-muted-foreground" />
        </Handle>
      )}
    </>
  )
}
