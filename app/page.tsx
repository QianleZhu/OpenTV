import { SiteNav } from "@/components/site-nav"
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
      <StudioScene />
      <div className="relative">
        <BoldLanding />
        <div className="relative z-20">
          <SiteFooter />
        </div>
      </div>
    </main>
  )
}
