# CLAUDE.md

Guidance for working in this repo. Keep this file current as the project evolves.

## What this is

**Inspira** — a two-layer system for **planning + producing** serialized short-form
video content. A human defines a topic/style; a planning **Agent** expands it into
episode-by-episode **inspirations**; a production **workflow** turns each inspiration
into a publishable short video. Product vision: [doc/product.md](doc/product.md).

**Current state:** authentication, server sessions, personal profiles, password
security, PostgreSQL/Prisma, Redis rate limits, email OTP, and OSS avatar uploads are
real. The **production (workflow) layer is now built end-to-end**: a self-written DAG
engine, a ComfyUI-style node system (`lib/workflow/`), real AI via Evolink (`lib/ai/`),
and a React Flow canvas to author/run/observe — multiple workflows per project, per-node
model selection, prompt-template injection, structured (JSON-schema) outputs, live run
progress over SSE. Still mock: the **planning (chat) Agent**, knowledge base, MCP, the
assets/team pages, market, and billing (`lib/app-data.ts` / `market-data.ts` /
`project-data.ts`; `workflow-data.ts` now only feeds the landing showcase).
Full inventory: [docs/features-and-todo.md](docs/features-and-todo.md).

## Core architecture principle: authoring (intelligence) vs production (execution)

**The single most important design decision** (2026-07-20; full rationale in
[docs/specs/2026-07-20-authoring-vs-production-split.md](docs/specs/2026-07-20-authoring-vs-production-split.md)).
The two layers are split by a **hard boundary — the finalized, human-reviewed shot script
(a content-library object)**. Keep intelligence on the authoring side; keep the production
workflow dumb.

- **Agent = design-time brain (authoring).** The open-ended, creative, ambiguous work:
  understand intent, draft the detailed per-shot prompts, choose reference assets, iterate
  with the human. Its output is written **into the content library as editable fields** —
  never fed straight to generation.
- **Human review gate.** The user reads/tunes the finalized prompts + reference assets in
  the content library. This is a **required** step: we have no prompt-craft 沉淀 yet, and
  high-quality AI video currently *requires* manual prompt review + adjustment.
- **Workflow = run-time dumb executor (production).** Consumes the finalized content
  **deterministically**: parse fields → pass (reference images + reference audio/music +
  finalized prompt + duration) to Seedance/TTS → compose. **No Agent nodes in the
  production DAG.**

Why: an Agent *inside* the production DAG (generating prompts at run time) is the worst of
both worlds — you lose the workflow's determinism/reviewability AND inherit the Agent's
non-determinism, with nothing to review before spending on generation. Separating them
buys review, reproducibility, and cheap per-shot re-runs.

Rules that follow:
- **Content library = single source of truth** (the finalized shot script). Detailed
  prompts live there as editable fields, not as an Agent node's runtime output.
- **Reference assets are finalized too** (hero/product sheets, character sheets, music):
  generate → review → save as asset, or use real photos / licensed audio. Consistency
  depends on them, so they are never a per-run gamble — they come from a separate "定妆"
  step (generate → review → save as asset), then the production workflow just references them.
- **The production workflow is "dumb" but not trivial.** It still orchestrates three
  deterministic things whose value is real: reference plumbing (consistency / `@图片N`
  mapping), fan-out + dependencies (shared hero → N parallel shots → aggregate), and the
  compose/finishing layer (stitch + subtitles + 3-layer audio + BGM, via Remotion). Its
  job is **orchestration + guarantees** (deterministic, reproducible, locally re-runnable,
  observable), NOT intelligence.
- **A dumb deterministic workflow is reusable** — a stable, tested "production line"
  template; per-video work = authoring content, not rebuilding the graph. This is what a
  workflow "blueprint" *should* be (the earlier `promo_shots`/`comic_episode` blueprints
  were test-only precisely because they baked Agent nodes into the line).
- **Higher quality bar → MORE workflow, not less.** "Let the Agent do it all" trades
  control for flexibility — fine for quick/exploratory output, wrong for high-quality
  craft. Agent + conditional logic only re-enter the DAG for **mass auto-production**
  (quantity over quality) — a different product than the one we are building.
- **schema + workflow are one coupled unit — a "TYPE".** A workflow reads specific fields
  (selectorPath / `extract` paths / `{{input.X}}`), so schema and workflow must change
  together. The reusable/forkable unit is therefore a **TYPE = { content schema + its
  workflow blueprint(s) }**, and it should be **user-customizable** (devs ship good default
  TYPEs; users fork + 二次开发), not developer-locked. Editing a TYPE is a **design-time**
  act (Agent co-edits schema + workflow to keep them consistent; `findTemplateIssues` /
  `validateGraph` catch mismatches) — distinct from per-instance runtime graph rebuilding
  (the rejected path). Near-term: ship a few polished default TYPEs first; open up
  customization gradually.

End state: the content library holds `{finalized prompt, reference-asset refs, duration,
caption}` per shot group; the production workflow is `content_input → resolve_refs →
generate_video_reference → tts → compose` with **zero agent nodes**; the true human-in-the-
loop pause-and-approve (Agent drafts → pause → human edits → resume) is a later LangGraph
`interrupt` capability — for now the content library *is* the review gate.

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
  workflow/                        production layer (real):
    node-spec.ts  nodes/           node development spec + 20 nodes (ComfyUI-style registry)
    engine/                        DAG scheduler, SSE events, artifact persistence
    graph.ts  project-workflows.ts  template-vars.ts   validation, multi-workflow, {{}} injection
  ai/                              AiGateway + Evolink client, model registry, agent model
  app-data.ts  project-data.ts  market-data.ts  workflow-data.ts   ← remaining mock data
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
  back to a **system stack** (PingFang / 宋体) defined in `app/globals.css`; Latin
  text uses Geist via `next/font`. Headings also use Geist — `--font-heading` points at
  `--font-sans` (Fraunces is still wired up but the v0 direction is all-Geist).
- **Product mock data remains in the `*-data.ts` modules.** Authentication and
  account features are real server-backed flows; do not replace them with mocks.
- **Design language = "v0 高级感": monochrome + one restrained accent.** Design tokens
  are CSS variables in `app/globals.css` (`:root`, surfaced via the `@theme inline`
  block). The palette is neutral (zero-chroma near-black ink, off-white page, pure-white
  cards, thin neutral borders) with a **single blue accent** carried by the historical
  `--vermilion` token (value repointed to blue) — used only for active/selected/focus/
  links, never as decoration. `--destructive` (red) is for delete/error, `--sage`
  (green) for success/status. Reuse tokens (`bg-card`, `text-ink`, `border-border`,
  `text-vermilion`, `text-destructive`, `text-muted-foreground`), don't hardcode colors.
  Card idiom: `rounded-xl border border-border bg-card shadow-sm`, hover
  `hover:border-foreground/20 hover:shadow-md`; headings `font-semibold tracking-tight`.
- **Route groups:** `(app)` wraps the logged-in shell; `projects/[id]` wraps the
  project workspace. Add app pages under the matching group so they inherit nav.
- **Heavy/3D/interactive components** are client components (`"use client"`) and the
  3D gallery is lazy-loaded with `dynamic(..., { ssr: false })`. Keep it that way.
- Type errors fail the production build. Remote avatar hosts must be explicitly
  allowed in `next.config.mjs`; do not disable Next image optimization globally.
- **Workflow nodes follow a spec.** A new node = one file in `lib/workflow/nodes/`
  exporting a `WorkflowNodeDefinition` (declaration + `execute` unified), registered in
  `nodes/registry.ts`. A `structured` output port must declare its field schema (static
  `schema`, or config-driven `schemaFromConfig`) so downstream nodes can perceive it.
  See the spec comment in `lib/workflow/node-spec.ts`.
- **Keep heavy deps out of the client bundle.** `node-catalog.ts` (the client-safe
  façade) is imported by canvas components, so node files must **lazy-import**
  runtime-heavy deps (the `ai` SDK, tool implementations) inside `execute()`, not at
  module top. Type-only `ai` imports are fine statically.
- **Artifact persistence only touches media ports** (image/video/audio); generated
  media is uploaded **public-read** (a deliberate deviation from the private+signed-URL
  norm for project assets — revisit when the asset library is real). Model IDs in graphs
  are **canonical** (`lib/ai/model-registry.ts`) and resolve to provider IDs at run time;
  don't hardcode provider IDs. Workflow **graphs are runtime data in the DB** — editing a
  graph's JSON needs no Prisma migration.

## Working agreements

- The user is **new to Next.js/React** — explain build/run steps in plain language and
  prefer the simplest correct approach.
- The **landing-page design direction is not finalized**; don't treat the current
  landing as settled.
- Verify changes with lint, typecheck, tests, production build, and a local smoke check
  before claiming done. Add a Prisma migration whenever `schema.prisma` changes.
