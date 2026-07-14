// 节点目录(门面):从节点注册表投影出「声明」,供画布/选择器/校验器/Agent 消费。
// 节点的开发规范见 node-spec.ts;每个节点的声明与执行一体,住在 nodes/ 下。
// 这里剥掉 execute,只暴露数据——客户端组件 import 这份目录,不 import 执行逻辑。

import { WORKFLOW_NODES } from "./nodes/registry"
import type { NodeTypeDef } from "./node-spec"

export {
  PORT_TYPES,
  isPortType,
  canConnect,
  resolvePortType,
  isPortVisible,
  visiblePorts,
  resolveOutputSchema,
  isSchemaFieldRow,
  effectiveOptions,
} from "./node-spec"
export type {
  PortType,
  PortSpec,
  ConfigField,
  ConfigFieldOption,
  SchemaFieldRow,
  SchemaFieldType,
  NodeActivity,
  NodeCategory,
  NodeTypeDef,
} from "./node-spec"

/// 目录 = 注册表的声明投影(剥掉 execute)
export const NODE_CATALOG: NodeTypeDef[] = WORKFLOW_NODES.map((node) => {
  const { execute, ...declaration } = node
  void execute
  return declaration
})

const catalogByType = new Map(NODE_CATALOG.map((node) => [node.type, node]))

export function getNodeType(type: string): NodeTypeDef | undefined {
  return catalogByType.get(type)
}

/// 序列化目录供 Agent 读取(NODE_CATALOG 已是 JSON 安全结构)
export function serializeCatalog(): NodeTypeDef[] {
  return NODE_CATALOG
}

/// 按目录声明的 default 组装新节点的初始 config
export function buildInitialConfig(type: string): Record<string, unknown> {
  const fields = getNodeType(type)?.configFields ?? []
  const config: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.default !== undefined) config[field.name] = field.default
  }
  return config
}
