import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
// 全部字体本地自托管（@fontsource），零 Google 网络依赖——
// 不再用 next/font/google，彻底避免拉取失败导致 dev/build 崩溃。
import '@fontsource-variable/geist/index.css' // 家族名 "Geist Variable"
import '@fontsource-variable/fraunces/index.css' // 家族名 "Fraunces Variable"（正体）
import '@fontsource-variable/fraunces/standard-italic.css' // Fraunces 斜体
import './globals.css'

// 字体家族名在 globals.css 的 @theme（--font-sans / --font-mono / --font-serif）里引用。
// 中日韩字形由系统栈兜底（PingFang / Songti）。

export const metadata: Metadata = {
  title: 'Inspira · 想法是最重要的东西',
  description:
    'Inspira:说个想法,剩下的交给它。和 Agent 聊出灵感,Agentic Workflow 自动做成片——一句话,变成一条条能直接发布的短视频。',
  generator: 'v0.app',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#f3efe5',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="zh"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className="bg-background"
    >
      <body className="font-sans antialiased" suppressHydrationWarning>
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
