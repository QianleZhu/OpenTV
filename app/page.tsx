import { SiteNav } from "@/components/site-nav"
import { CameraScene } from "@/components/landing/camera-scene"
import { BoldLanding } from "@/components/landing/bold-landing"
import { SiteFooter } from "@/components/landing/site-footer"

// OpenTV 落地页 —— 「开机」:浅色棚拍世界里一台真 3D 古董摄影机(686KB glb)当主角,
// 滚动驱动它随章节走位;巨字排版 + 多速视差 + SVG 描边巨号 + canvas 生成分镜画。
// three.js/WebGL(模型与棚光)· GSAP ScrollTrigger(走位与视差)· SVG(巨号/胶片线)·
// canvas 2D(生成式分镜)各司其职;文案只讲产品,不讲技术。
export default function HomePage() {
  return (
    <main className="relative min-h-screen bg-background">
      <SiteNav />
      <CameraScene />
      <div className="relative">
        <BoldLanding />
        <div className="relative z-20">
          <SiteFooter />
        </div>
      </div>
    </main>
  )
}
