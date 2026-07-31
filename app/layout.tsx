import { Analytics } from '@vercel/analytics/next'
import { ToastProvider } from '@/components/ui/toast'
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
  // 和 ICP 备案填的「服务名称」保持一致:备案审核会核对备案信息与网站首页,
  // 对不上会被驳回。改这行之前先确认备案那边填的是什么。
  title: 'OpenTV-灵感画布 · 把想法做成成片',
  description:
    'OpenTV:一块无限画布配一个懂创作的 Agent 精雕精品,一套工作流 Agent 无人值守跑量产。说一个想法,做成一整季短片。',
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
        {/* toast 挂在根布局:画布(/canvas/[id])在 (app) 之外,只挂 (app) 的话画布里用不了 */}
        <ToastProvider>{children}</ToastProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
