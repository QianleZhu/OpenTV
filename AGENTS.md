# Repository Guidelines

## Project Structure & Module Organization

Inspira uses Next.js 16 with the App Router. Public and authenticated routes live in `app/`; `(app)` is the shared signed-in shell, while `projects/[id]` is the project workspace. API handlers are under `app/api`. Group feature components in `components/landing`, `components/app`, `components/project`, and `components/auth`; reusable UI primitives belong in `components/ui`. Shared server/client helpers live in `lib/`, Prisma schema and migrations in `prisma/`, static assets in `public/`, and product notes in `doc/` and `docs/`.

## Build, Test, and Development Commands

Use npm; `package-lock.json` is authoritative.

- `npm install`: install exact project dependencies.
- `npm run dev`: start the local app at `http://localhost:3000`.
- `npm run lint`: run ESLint across the repository.
- `npm run typecheck`: run TypeScript without emitting files.
- `npm test`: run all Vitest unit and interaction tests once.
- `npm run build`: create the production Turbopack build.
- `npx prisma validate`: validate the Prisma schema and environment.

## Coding Style & Naming Conventions

Write TypeScript with two-space indentation and React function components. Use `@/` imports, kebab-case filenames (`password-block.tsx`), PascalCase components, and camelCase helpers. Prefer existing Tailwind theme tokens from `app/globals.css`; use `lucide-react` for icons. Keep server-only code out of client components and validate untrusted input at the API boundary.

## Testing Guidelines

Vitest and Testing Library are configured. Colocate tests as `*.test.ts` or `*.test.tsx`. Add focused tests for validation, security boundaries, and user interactions; mock only external I/O. No fixed coverage threshold is enforced. Before opening a PR, run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.

## Commit & Pull Request Guidelines

Recent commits follow short Conventional Commit summaries such as `fix: secure avatar upload pipeline`. Keep each commit focused. PRs should explain behavior and risk, link the relevant task, list validation commands, call out migrations or configuration changes, and include screenshots for visible UI changes.

## Security & Configuration

Copy values from `.env.example`; never commit `.env` or credentials. Apply new Prisma migrations before deployment. Avatar objects may be public-read, but project assets and knowledge files must remain private and use short-lived signed URLs.
