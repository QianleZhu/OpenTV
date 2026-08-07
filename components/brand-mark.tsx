// OpenTV 的品牌标(字标 V)。**唯一事实源是 public/icon.svg**,这里是它的 React 版:
// 内联 SVG 而不是 <img src="/icon.svg">,这样能跟着 currentColor 走(浅底墨色、深底白色、
// 放在墨色块上就用纸色),也省一次网络请求。
//
// 别再用 lucide 的 Sparkles 当 Logo —— 那是个装饰图标,不是品牌标。
// 改这里的路径时记得同步 public/icon.svg,反之亦然。

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      className={className}
    >
      <path d="M22 20 L60 20 L102 107.7 L144 20 L158 20 L90 162 Z" fill="currentColor" />
    </svg>
  )
}
