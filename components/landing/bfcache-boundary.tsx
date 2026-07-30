"use client"

// 前进/后退恢复时,把里面的客户端组件整棵重挂一次。
//
// 为什么需要:浏览器的 bfcache 会把整页冻起来,回来时【不重跑 effect】。而落地页的重活
// 全在 effect 里——three.js 场景(渲染器 + canvas)和 GSAP ScrollTrigger。离开页面时
// React 卸载它们、清理函数把 canvas 摘掉;恢复后没有任何东西再把它建回来,于是
// 「机器人不见了、视差不动了」,但 DOM 里的文字还在(实测 navType=back_forward、
// 挂载点 children=0、ScrollTrigger 数量 0)。
//
// 换 key 让子树重挂 = 所有 effect 重跑一遍,场景和滚动触发器自然重建。
// 只在 e.persisted(真的是从 bfcache 出来)时做,普通导航不受影响。

import { Fragment, useEffect, useState, type ReactNode } from "react"

export function BfcacheBoundary({ children }: { children: ReactNode }) {
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setGeneration((g) => g + 1)
    }
    window.addEventListener("pageshow", onPageShow)
    return () => window.removeEventListener("pageshow", onPageShow)
  }, [])

  return <Fragment key={generation}>{children}</Fragment>
}
