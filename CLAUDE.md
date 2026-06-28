# CLAUDE.md

Guidance for working in this repo. Keep this file current as the project evolves.

## What this is

**Inspira** — a two-layer system for **planning + producing** serialized short-form
video content. A human defines a topic/style; a planning **Agent** expands it into
episode-by-episode **inspirations**; a production **workflow** turns each inspiration
into a publishable short video. Product vision: [doc/product.md](doc/product.md).

**Current state:** authentication, server sessions, personal profiles, password
security, PostgreSQL/Prisma, Redis rate limits, email OTP, and OSS avatar uploads are
implemented. Product/workflow content still uses mock data in `lib/*.ts`; AI and the
workflow engine are not connected. Full inventory: [docs/features-and-todo.md](docs/features-and-todo.md).

## Commands (npm only)

```bash
npm install      # after pulling code / when you see "next: command not found"
npm run dev      # dev server → http://localhost:3000  (Ctrl+C to stop)
npm run build    # production build (Turbopack)
npm run start    # serve the production build
npm run lint     # eslint
npm run typecheck # TypeScript checks
npm test         # Vitest tests
npx prisma validate # validate database schema
```

Use **npm**, not pnpm — the only lockfile is `package-lock.json`. Don't reintroduce
`pnpm-lock.yaml`.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS v4 ·
shadcn / Base UI (`components/ui`) · Motion (`motion/react`) · GSAP ·
three.js + @react-three/fiber + drei (landing 3D gallery) · lucide-react · recharts.

## Layout

```
app/
  page.tsx               landing page (public)
  login/  register/      Better Auth login and registration
  api/                    auth, account security, and upload handlers
  (app)/                 authed app shell (shared sidebar: AppSidebar)
    workspace/ market/ market/[id]/ billing/ account/ settings/
  projects/[id]/         single-project workspace (shared project nav)
    page · chat · knowledge · workflow · assets · mcp · team
components/
  landing/  app/  project/  auth/   feature components by area
  ui/                              shadcn / Base UI primitives
lib/
  auth.ts  redis.ts  email.ts  avatar.ts  server infrastructure
  storage/                         OSS/S3 storage helpers
  app-data.ts  project-data.ts  workflow-data.ts  market-data.ts   ← ALL mock data
  utils.ts     (cn helper)
prisma/                   PostgreSQL schema and migrations
doc/product.md            product vision ("why")
docs/features-and-todo.md feature inventory + roadmap ("what / next")
```

Mapping to the product's two layers: `projects/[id]/chat` = planning layer (Agent),
`projects/[id]/workflow` = production layer (deterministic pipeline),
`projects/[id]/assets` = the inspiration-library outputs.

## Conventions & gotchas

- **Never load CJK fonts via `next/font/google`.** Turbopack can't resolve the CJK
  font `src` (and it needs the network), which crashes `dev`/`build`. CJK glyphs fall
  back to a **system stack** (Songti / PingFang) defined in `app/globals.css`; Latin
  display uses Fraunces + Geist via `next/font`. See the comment in `app/layout.tsx`.
- **Product mock data remains in the `*-data.ts` modules.** Authentication and
  account features are real server-backed flows; do not replace them with mocks.
- **Design tokens / theme** are CSS variables in `app/globals.css` (`@theme` block):
  warm paper/ink palette + a single vermilion (朱砂) accent. Reuse these, don't
  hardcode colors. One accent color for the whole app.
- **Route groups:** `(app)` wraps the logged-in shell; `projects/[id]` wraps the
  project workspace. Add app pages under the matching group so they inherit nav.
- **Heavy/3D/interactive components** are client components (`"use client"`) and the
  3D gallery is lazy-loaded with `dynamic(..., { ssr: false })`. Keep it that way.
- Type errors fail the production build. Remote avatar hosts must be explicitly
  allowed in `next.config.mjs`; do not disable Next image optimization globally.

## Working agreements

- The user is **new to Next.js/React** — explain build/run steps in plain language and
  prefer the simplest correct approach.
- The **landing-page design direction is not finalized**; don't treat the current
  landing as settled.
- Verify changes with lint, typecheck, tests, production build, and a local smoke check
  before claiming done. Add a Prisma migration whenever `schema.prisma` changes.
