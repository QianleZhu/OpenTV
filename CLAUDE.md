# CLAUDE.md

Guidance for working in this repo. Keep this file current as the project evolves.

## What this is

**Inspira** — a two-layer system for **planning + producing** serialized short-form
video content. A human defines a topic/style; a planning **Agent** expands it into
episode-by-episode **inspirations**; a production **workflow** turns each inspiration
into a publishable short video. Product vision: [doc/product.md](doc/product.md).

**Current state: high-fidelity FRONTEND PROTOTYPE.** All pages/flows exist, but all
data is hardcoded mock in `lib/*.ts`. **No backend, no database, no real AI, no real
auth yet.** Full feature inventory + roadmap: [docs/features-and-todo.md](docs/features-and-todo.md).

## Commands (npm only)

```bash
npm install      # after pulling code / when you see "next: command not found"
npm run dev      # dev server → http://localhost:3000  (Ctrl+C to stop)
npm run build    # production build (Turbopack)
npm run start    # serve the production build
npm run lint     # eslint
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
  login/  register/      auth UI (no real auth)
  (app)/                 authed app shell (shared sidebar: AppSidebar)
    workspace/ market/ market/[id]/ billing/ account/ settings/
  projects/[id]/         single-project workspace (shared project nav)
    page · chat · knowledge · workflow · assets · mcp · team
components/
  landing/  app/  project/  auth/   feature components by area
  ui/                              shadcn / Base UI primitives
lib/
  app-data.ts  project-data.ts  workflow-data.ts  market-data.ts   ← ALL mock data
  utils.ts     (cn helper)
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
- **Mock data lives in `lib/*.ts`.** Pages import it directly — there is no API layer
  yet. When adding a feature, follow this pattern until the backend exists.
- **Design tokens / theme** are CSS variables in `app/globals.css` (`@theme` block):
  warm paper/ink palette + a single vermilion (朱砂) accent. Reuse these, don't
  hardcode colors. One accent color for the whole app.
- **Route groups:** `(app)` wraps the logged-in shell; `projects/[id]` wraps the
  project workspace. Add app pages under the matching group so they inherit nav.
- **Heavy/3D/interactive components** are client components (`"use client"`) and the
  3D gallery is lazy-loaded with `dynamic(..., { ssr: false })`. Keep it that way.
- `next.config.mjs` sets `typescript.ignoreBuildErrors: true` and unoptimized images
  (v0-generated). Type errors won't fail the build — run `tsc`/editor checks yourself.

## Working agreements

- The user is **new to Next.js/React** — explain build/run steps in plain language and
  prefer the simplest correct approach.
- The **landing-page design direction is not finalized**; don't treat the current
  landing as settled.
- Verify changes with `npm run build` (and a quick `npm run dev` smoke check) before
  claiming done.
