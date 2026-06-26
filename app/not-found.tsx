import Link from "next/link"

export default function NotFound() {
  return (
    <main className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div className="paper-grain pointer-events-none absolute inset-0" />

      <p className="relative font-mono text-xs uppercase tracking-[0.3em] text-vermilion">
        404 · 这一页走丢了
      </p>

      <h1 className="relative mt-6 font-heading text-6xl font-medium leading-none tracking-tight text-ink sm:text-7xl">
        没找到这条灵感
      </h1>

      <p className="relative mt-6 max-w-sm leading-relaxed text-foreground/60 text-pretty">
        你要找的页面不在这里。也许它还没被想出来——回首页,从一句话重新开始。
      </p>

      <Link
        href="/"
        className="relative mt-10 inline-flex items-center gap-2 rounded-full bg-ink px-7 py-3.5 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
      >
        ← 回到首页
      </Link>
    </main>
  )
}
