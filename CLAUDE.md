# CLAUDE.md

Guidance for working in this repo. Keep this file current as the project evolves.

## What this is

**Inspira** — a tool for **planning + producing** serialized short-form video content.
A project **is one infinite canvas**: a human drops in a topic/script, works on the canvas
with **nodes** (script generator, image, video, …), and a side **Agent** copilots the
creation. Full architecture in
[docs/specs/2026-07-24-canvas-dual-form-architecture.md](docs/specs/2026-07-24-canvas-dual-form-architecture.md).

**Current state:**
- **Real / built:** authentication, server sessions, personal profiles, password
  security, PostgreSQL/Prisma, Redis rate limits, email OTP, OSS uploads,
  **invite-only registration** (`lib/invite.ts`), **Docker deployment**
  (`Dockerfile` + `docker-compose.yml`, see [README.md](README.md)).
- **Creative canvas — the active build:** an infinite React Flow canvas
  (`components/canvas/`) with a **unified node system** (media node = image/video/audio,
  script node, text node), a **side Agent copilot** (real streaming chat, node-reference,
  «/» technique references), and the **shared asset library**. The **script node** runs a
  **LangGraph** pipeline internally (剧本→分镜→合成提示词, with a reflection loop); media
  generation is **real via Evolink** (`lib/ai/`). Storyboard generation is server-side and
  persisted (`Storyboard` table). Keyframe extraction is real infra (`lib/media/keyframes/`).
- **Deleted (2026-07-29):** the old drag-node **DAG workflow engine + content library**
  (`lib/workflow/`, `lib/content/`, the `projects/[id]` multi-page workspace,
  `content_object`/`workflow_*`/`run_step` tables). The production form is being rebuilt on
  LangGraph + Remotion — **not started yet**.
- **Still mock:** market and billing (`lib/app-data.ts` / `market-data.ts` /
  `project-data.ts`).

Full inventory: [docs/features-and-todo.md](docs/features-and-todo.md).

## Core architecture: Canvas dual-form (画布双形态)

**The most important design decision** (2026-07-24, sparked by studying **LibTV** =
LiblibAI's infinite-canvas + node platform; full rationale in
[docs/specs/2026-07-24-canvas-dual-form-architecture.md](docs/specs/2026-07-24-canvas-dual-form-architecture.md)).
Supersedes the 2026-07-20 "authoring vs production" split (history in
[docs/specs/2026-07-20-authoring-vs-production-split.md](docs/specs/2026-07-20-authoring-vs-production-split.md)).

- **Project = one canvas (1:1). The canvas is the主体; the Agent is a side copilot**
  (creates nodes, edits node data, answers/optimizes) — **not** the graph-builder /
  run-trigger. Killed the old "one project → many canvases + many chat threads" model.
- **Two product forms, kept separate:**
  - **Creative canvas** (quality > efficiency, human-in-the-loop) — *the current build*:
    infinite canvas + nodes + side Agent. Orchestration **sinks INTO nodes** — the **script
    node** runs a **LangGraph** graph internally (reflection loop `generate→critique→revise`;
    human `interrupt`/checkpointer TBD), because a one-pass DAG can't deliver stable high
    quality. Flat 分镜 (dropped the old 分镜组→shots two layers).
  - **Production pipeline** (efficiency > quality, unattended) — *not started*: a stable
    auto pipeline 剧本→生图→视频→发布 built on **LangGraph + Remotion** (HyperFrame-style
    营销号 / 图文视频). The old idea of reusing a DAG engine here is dead.
- **Except the shared asset library, the two forms are fully separate** — nodes,
  orchestration, data model, UI, and Agent are each developed independently per form; do
  **not** couple them for reuse. (Evolink client + model registry are shared *dependencies*,
  not a shared layer.)
- **Nodes are developed one by one.** A node = a self-contained unit: its own internal
  data, its own internal impl (wizard / multi-agent / sub-graph — **our choice, hidden from
  users**), and a **uniform outward contract**: state + referenceable output ports
  (`@语义名` w/ stable ids, not `@图片N`) + actions (used by both UI buttons and the side
  Agent, via `agent-contract.ts`) + views. **"Workflow" is not a user-visible concept** on
  the creative side; node-to-node lines are data lineage (reference / dirty-propagation),
  not a graph the user builds.
- **内容库 / ContentObject is gone** (code + DB, deleted 2026-07-29). The script node's
  intermediate state (shots, assets, prompts) lives in the **`Storyboard` table**, keyed by
  project + node id.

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
npx prisma migrate dev --name <name>   # create + apply a migration (needs an interactive shell)

docker compose up -d --build   # 部署:app + PostgreSQL + Redis(启动先 migrate deploy)
```

Use **npm**, not pnpm — the only lockfile is `package-lock.json`. Don't reintroduce
`pnpm-lock.yaml`.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS v4 ·
shadcn / Base UI (`components/ui`) · Motion (`motion/react`) · GSAP ·
three.js + @react-three/fiber + drei (landing 3D gallery) · lucide-react · recharts.

**Creative-canvas / AI stack:** **@xyflow/react** (React Flow v12, the canvas) ·
**AI SDK v7** (`ai`, `@ai-sdk/react` useChat) · **@langchain/langgraph** (script-node
orchestration) · **Remotion** (video compose/render, out-of-process) · **ffmpeg-static**
(keyframe extraction). AI provider = **Evolink** (`lib/ai/`).

## Layout

```
app/
  page.tsx               landing page (public)
  login/  register/      Better Auth login and registration
  canvas/[projectId]/    THE project workspace — full-screen infinite canvas (no sidebar)
  (app)/                 authed app shell (shared sidebar: AppSidebar)
    workspace/ market/ market/[id]/ billing/ account/ settings/ skills/
  api/
    auth/ account/ upload/ skills/ styles/          auth, account, uploads, 技巧库, 风格
    projects/[projectId]/
      canvas/            load/save the canvas graph (optimistic-locked)
      chat/  agent-config/  agent/                  side Agent (sessions, config, prompt preview)
      storyboard/        script-node stages: shots + asset-image + compose + frame + video
      generate/          standalone node generation (image / video)
      keyframes/         video → keyframes (vision attachments)
      assets/  upload/   asset library + generic media upload
components/
  canvas/                the creative canvas:
    infinite-canvas.tsx  React Flow host (pan/zoom/select, optimistic-lock save)
    nodes/               media-node · script-node · text-node · group-nodes ·
                         agent-contract.ts (node↔Agent contract) · storyboard-store.ts
    canvas-agent-panel.tsx  side Agent copilot (useChat + node-ref + «/» skills + vision)
    asset-library.tsx  media-lightbox  image-annotator  edges/
  landing/  app/  auth/   feature components by area
  ui/                     shadcn / Base UI primitives
lib/
  auth.ts  redis.ts  email.ts  avatar.ts  db.ts  require-session.ts   server infrastructure
  projects/access.ts      findAccessibleProject — org-membership guard shared by all project routes
  storage/                OSS/S3 helpers
  script/                 script-node engine: storyboard.ts (LangGraph 阶段1) · compose.ts (阶段3) ·
                          prompts.ts · refs.ts (@语义名 → per-model ref syntax) · video.ts ·
                          asset-image.ts · styles/ (风格包)
  ai/                     AiGateway + Evolink client, model registry, agent model, providers/
  media/keyframes/        content-aware keyframe extraction (infra service, ffmpeg-static)
  video/render.ts         Remotion render entry (spawns out-of-process)
  assets/store.ts         asset library data access (the one shared layer)
  skills/  agent/  chat/  技巧库(PromptSkill) · Agent tools/system-prompt/config · chat store
  app-data.ts  project-data.ts  market-data.ts     ← remaining mock data
  utils.ts                (cn helper)
prisma/                   PostgreSQL schema and migrations
remotion/                 Remotion compositions (rendered out-of-process, not in the Next graph)
docs/features-and-todo.md feature inventory + roadmap ("what / next")
docs/specs/               design specs (canvas dual-form is the current architecture)
```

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
  (green) for success/status. **`--violet` (紫) is a deliberate single exception** — used
  ONLY for the「/」-referenced technique chip in the canvas Agent composer (per product
  decision); don't spread purple elsewhere. Reuse tokens (`bg-card`, `text-ink`, `border-border`,
  `text-vermilion`, `text-destructive`, `text-muted-foreground`), don't hardcode colors.
  Card idiom: `rounded-xl border border-border bg-card shadow-sm`, hover
  `hover:border-foreground/20 hover:shadow-md`; headings `font-semibold tracking-tight`.
- **Route groups:** `(app)` wraps the logged-in shell (shared sidebar). The canvas
  (`app/canvas/[projectId]`) is intentionally **outside** `(app)` — it's a full-screen
  workspace with no sidebar. Add app pages under `(app)` so they inherit nav.
- **Canvas nodes follow a contract.** A node type = a component under
  `components/canvas/nodes/` + an entry in `agent-contract.ts` (the Agent-facing slice:
  `buildContext` / `updateSpec` / `applyUpdate` / `getOutput`) so the side Agent can
  perceive and edit it uniformly. The unified **media node** resolves image/video/audio and
  can be **bound** (reads/writes a `Storyboard` record) or **standalone** (`node.data` +
  `/generate/*`). Output references use **`@语义名`** and are rewritten to per-model syntax
  (Seedance `@图片N` / Kling `<<<image_N>>>`) at generation time in `lib/script/refs.ts`.
- **Script-node orchestration = LangGraph, model calls = AI SDK + Evolink.** LangGraph
  (`lib/script/storyboard.ts`) does **orchestration only** (state / cycles / reflection);
  every model call inside a graph node still goes through `getAgentModel` + Evolink. Prompts
  live in `lib/script/prompts.ts` (the real quality lever). Structured outputs use
  `Output.object` + `jsonSchema`.
- **Heavy/native deps stay out of the Next bundle.** **Remotion** (`@remotion/*`) and
  **ffmpeg-static** are in `serverExternalPackages` (next.config.mjs) — they use
  `__dirname`-based binary paths that break when bundled (path becomes virtual `/ROOT/`).
  Render Remotion via a **spawned child process** (`lib/video/render.ts` → `remotion/`),
  never import the bundler/renderer into the Next graph. Keyframe extraction spawns
  `ffmpeg-static` as a subprocess too.
- **Heavy/3D/interactive components** are client components (`"use client"`) and the
  3D gallery is lazy-loaded with `dynamic(..., { ssr: false })`. Keep it that way.
- Type errors fail the production build. Remote image hosts must be explicitly allowed in
  `next.config.mjs`; do not disable Next image optimization globally.
- **Generated media is uploaded public-read** (a deliberate deviation from the
  private+signed-URL norm — revisit when the asset library hardens). Model IDs in node data
  are **canonical** (`lib/ai/model-registry.ts`) and resolve to provider IDs at run time;
  don't hardcode provider IDs.
- **The canvas graph is runtime JSON in the DB** (`Canvas.graph`) — editing it needs no
  Prisma migration. Saves are **optimistic-locked** (baseVersion = `updatedAt` → 409 on
  conflict); don't clobber. Project access is guarded by `lib/projects/access.ts` in every
  project route.
- **AI provider keys live in the DB, per organization — never in `.env`.** Users fill their
  own Evolink key at 「设置 → AI 服务」; it is AES-256-GCM encrypted (`lib/crypto/secret.ts`,
  key derived from `BETTER_AUTH_SECRET`) in `ProviderCredential`. Routes that call AI **must**
  be wrapped with `withProjectAi` (`lib/credentials/route.ts`) — it resolves the org's
  credential and runs the handler inside `runWithAiCredentials` (AsyncLocalStorage), so
  LangGraph nodes and detached background jobs get it without threading params.
  Two traps already paid for: (1) `enterWith` inside an awaited helper does **not** propagate
  to the caller — hence a wrapper, not a guard function; (2) provider adapters must capture
  the key **when constructing the model/client**, not at fetch time, because a streamed
  response's HTTP request can fire after the handler returned.
- **Registration is invite-only** (`INVITE_CODES` in `.env`, logic in `lib/invite.ts`).
  The single choke point is `databaseHooks.user.create.before` in `lib/auth.ts` — every
  path that creates a user (password sign-up, email OTP, any future social provider) must
  carry a valid code, so adding an OAuth provider never reopens registration. Production
  **fails closed** (no codes configured → nobody can register). emailOTP has
  `disableSignUp: true`: codes only log existing accounts in.
- **Docker deploy does NOT use `output: "standalone"`** — Remotion renders in a *spawned*
  child process that Next's dependency tracing can't see, so standalone would prune
  `@remotion/*`. The runner stage installs prod deps + the Chrome headless-shell system
  libs, copies the `prisma` CLI from the builder for `migrate deploy`, and must keep
  `remotion/` sources (the child process bundles them at render time).

## Working agreements

- The user is **new to Next.js/React** — explain build/run steps in plain language and
  prefer the simplest correct approach.
- The **landing-page design direction is not finalized**; don't treat the current
  landing as settled.
- Verify changes with lint, typecheck, tests, production build, and a local smoke check
  before claiming done. Add a Prisma migration whenever `schema.prisma` changes (in a
  non-interactive shell, `migrate dev` refuses data loss — hand-author the SQL and apply
  with `migrate deploy`, as the 2026-07-29 cleanup did).
- **Don't run `npm run build` while the user's `next dev` is up** — they share `.next` and
  it corrupts the dev server (routes 404). Verify with typecheck + vitest instead; build
  only when dev is stopped.
