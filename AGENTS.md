# Repository Guidelines

## Project Structure & Module Organization

This repository is a Next.js 16 App Router frontend prototype for Inspira. Route files live in `app/`: the public landing page is `app/page.tsx`, auth screens are under `app/login` and `app/register`, the logged-in shell is `app/(app)`, and project workspaces are under `app/projects/[id]`. Feature components are grouped by area in `components/landing`, `components/app`, `components/project`, and `components/auth`; shared primitives live in `components/ui`. Mock business data is centralized in `lib/*.ts`. Static images and icons live in `public/`. Project notes and roadmap items live in `docs/`.

## Build, Test, and Development Commands

Use npm only; `package-lock.json` is the lockfile.

- `npm install`: install dependencies after cloning or pulling changes.
- `npm run dev`: start the local Next dev server at `http://localhost:3000`.
- `npm run build`: create a production build with Turbopack.
- `npm run start`: serve the production build after `npm run build`.
- `npm run lint`: run ESLint across the repository.
- `npx tsc --noEmit`: optional TypeScript check; `next.config.mjs` currently ignores TypeScript build errors.

## Coding Style & Naming Conventions

Write TypeScript and React function components. Use two-space indentation, path alias imports such as `@/lib/utils`, and Tailwind CSS classes for styling. Component files use kebab-case names like `project-card.tsx`; exported React components use PascalCase. Keep mock data in `lib/*.ts` until a backend exists. Reuse theme variables from `app/globals.css` instead of hardcoding colors. Use `lucide-react` for icons and keep heavy interactive or 3D components as client components with `"use client"`.

## Testing Guidelines

No test framework or test files are configured yet. For now, verify changes with `npm run lint`, `npx tsc --noEmit`, and `npm run build`. When adding tests, prefer colocated names such as `component-name.test.tsx` or route-focused tests near the feature they cover. Include interaction tests for dialogs, navigation, workflow canvas behavior, and any future data-loading logic.

## Commit & Pull Request Guidelines

Recent commits use short, imperative summaries such as `Switch to npm, fix CJK fonts, add full app prototype`. Keep commits focused and mention the user-visible change first. Pull requests should include a brief description, linked issue or task when available, screenshots for UI changes, and the validation commands run.

## Configuration & Agent Notes

This app currently has no backend, database, real AI integration, or real auth; pages read hardcoded mock data directly from `lib/*.ts`. Do not load CJK fonts through `next/font/google`; use the system CJK stack already defined in `app/globals.css`.
