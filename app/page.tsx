import { SiteNav } from "@/components/site-nav"
import { SmoothScroll } from "@/components/landing/smooth-scroll"
import { Cursor } from "@/components/landing/cursor"
import { Loader } from "@/components/landing/loader"
import { TunnelScene } from "@/components/landing/tunnel-scene"
import { Stage } from "@/components/landing/stage"
import { HowItWorks } from "@/components/landing/how-it-works"
import { SiteFooter } from "@/components/landing/site-footer"

// OpenTV 落地页 —— Active Theory 式滚动叙事:
// 固定的 WebGL「帧隧道」垫底(滚动 = 镜头深入),#ov-stage 内三幕文字,
// 之后是实底的「怎么做」与结尾 CTA(隧道尽头光核透出)。
// 深色影院感由 .ov 作用域 token 承载(globals.css),独立于 app 浅色系统。
export default function HomePage() {
  return (
    <main className="ov relative min-h-screen">
      <SmoothScroll />
      <Loader />
      <Cursor />
      <TunnelScene />
      <SiteNav />
      <div className="relative z-10">
        <Stage />
        <HowItWorks />
        <SiteFooter />
      </div>
    </main>
  )
}
