// vitest 里 `import "server-only"` 的替身。
//
// 那个包由 Next 提供,作用是「被客户端 bundle 引到就在构建期报错」;在 vitest(node 环境)
// 里它既不存在也没有意义。以前没人踩到,是因为 server-only 模块只出现在集成测试里,
// 而集成测试默认跳过 —— 直到计费装饰器被 lib/ai/providers/registry.ts 引入,
// 才把它拖进了普通单测的依赖图。
export {}
