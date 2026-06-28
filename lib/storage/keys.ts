// 统一管理 OSS key 命名规范，方便权限策略（RAM Policy）和 CDN 缓存策略按路径前缀配置。
//
// 目录结构：
//   avatars/{userId}/                    用户头像
//   projects/{projectId}/assets/         项目产物（成片、音频、图片）
//   projects/{projectId}/knowledge/      知识库文档
//   projects/{projectId}/covers/         项目封面
//   orgs/{orgId}/logos/                  组织 Logo
//   tmp/                                 临时文件（预签名上传落点，定期清理）

export const storageKeys = {
  avatar: (userId: string, version: string) =>
    `avatars/${userId}/${version}.webp`,

  projectAsset: (projectId: string, filename: string) =>
    `projects/${projectId}/assets/${filename}`,

  projectCover: (projectId: string, ext: string) =>
    `projects/${projectId}/covers/cover.${ext}`,

  knowledge: (projectId: string, filename: string) =>
    `projects/${projectId}/knowledge/${filename}`,

  orgLogo: (orgId: string, ext: string) =>
    `orgs/${orgId}/logos/logo.${ext}`,

  // 临时上传 key（前端直传用），建议 OSS 生命周期规则 1 天后自动删除
  tmp: (filename: string) => `tmp/${Date.now()}-${filename}`,
}

// 从 key 中提取文件扩展名
export function extFromKey(key: string) {
  return key.split(".").pop() ?? ""
}
