import { SiteNav } from "@/components/site-nav"
import { BfcacheBoundary } from "@/components/landing/bfcache-boundary"
import { StudioScene } from "@/components/landing/studio-scene"
import { BoldLanding } from "@/components/landing/bold-landing"
import { SiteFooter } from "@/components/landing/site-footer"

// OpenTV 落地页 —— 「一人片场」:一个机器人小创作者在四个工位间真实走位干活
// (写剧本 → 排分镜 → 掌机开拍 → 剪辑),滚动 = 镜头横移跟拍;分镜板/剪辑屏/电视
// 都贴着真 AI 剧照。three.js(角色动画+棚光)· GSAP ScrollTrigger(进度与视差)·
// SVG(描边巨号/齿孔线)· 巨字排版;文案只讲产品,不讲技术。
export default function HomePage() {
  return (
    <main className="relative min-h-screen bg-background">
      <SiteNav />
      {/* 前进/后退从 bfcache 回来时重挂一次:3D 场景与 ScrollTrigger 都靠 effect 建立,
          而 bfcache 恢复不重跑 effect(否则机器人和视差都不会再出现) */}
      <BfcacheBoundary>
        <StudioScene />
        <div className="relative">
          <BoldLanding />
          <div className="relative z-20">
            {/* 备案号在服务端读:client 组件读不到 process.env,
                NEXT_PUBLIC_ 又会在构建时写死(而构建看不到 .env) */}
            <SiteFooter icpLicense={process.env.ICP_LICENSE} />
          </div>
        </div>
      </BfcacheBoundary>
    </main>
  )
}
