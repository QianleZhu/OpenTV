# Auth and Profile Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. It will decide whether each batch should run in parallel or serial subagent mode and will pass only task-local context to each subagent. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make authentication, registration, profile editing, password management, email OTP delivery, and avatar uploads safe and production-verifiable while leaving WeChat binding unchanged.

**Architecture:** Keep Better Auth as the identity boundary, but add tested application helpers for redirect/profile validation, atomic Redis operations, idempotent user provisioning, and authenticated server layouts. Replace direct avatar PUTs with a server image-processing pipeline and split the real password workflow into a focused component.

**Tech Stack:** Next.js 16 App Router, Better Auth 1.6, Prisma/PostgreSQL, ioredis, Aliyun OSS through AWS SDK v3, Sharp, Zod, Vitest, Testing Library, ESLint.

---

### Task 1: Restore the delivery toolchain

**Files:**
- Modify: `package.json`
- Modify: `next.config.mjs`
- Create: `eslint.config.mjs`
- Create: `vitest.config.ts`
- Create: `vitest.setup.ts`

- [ ] **Step 1: Install runtime and development dependencies**

Run:

```bash
npm install sharp zod
npm install --save-dev vitest jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom eslint eslint-config-next
```

Expected: `package-lock.json` records all packages and both commands exit 0.

- [ ] **Step 2: Add executable quality scripts**

Set the scripts to:

```json
{
  "test": "vitest run",
  "test:watch": "vitest",
  "typecheck": "tsc --noEmit",
  "lint": "eslint ."
}
```

Create `vitest.config.ts` with the `@` alias mapped to the repository root and Node as the default environment. Create `vitest.setup.ts` importing `@testing-library/jest-dom/vitest`. Create a flat Next.js ESLint config using `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`, ignoring `.next`, `coverage`, and generated Prisma output.

- [ ] **Step 3: Make production builds enforce TypeScript**

Remove `typescript.ignoreBuildErrors` from `next.config.mjs`. Preserve the current image behavior until Task 6 configures remote image hosts.

- [ ] **Step 4: Verify the baseline tools execute**

Run:

```bash
npm run typecheck
npm run lint
```

Expected: both commands exit 0. Task 1 remains incomplete until any existing lint findings are corrected without changing application behavior. Vitest is first run after Task 2 creates the initial failing test.

- [ ] **Step 5: Commit the toolchain**

```bash
git add package.json package-lock.json next.config.mjs eslint.config.mjs vitest.config.ts vitest.setup.ts
git commit -m "chore: add auth quality gates"
```

### Task 2: Validate redirects and profile input

**Files:**
- Create: `lib/auth-security.ts`
- Create: `lib/auth-security.test.ts`
- Modify: `components/auth/auth-form.tsx`

- [ ] **Step 1: Write failing security-helper tests**

Cover these exact cases:

```ts
expect(safeRedirectTarget("/projects/1?tab=chat")).toBe("/projects/1?tab=chat")
expect(safeRedirectTarget("javascript:alert(1)")).toBe("/workspace")
expect(safeRedirectTarget("//evil.example")).toBe("/workspace")
expect(safeRedirectTarget("/\\evil.example")).toBe("/workspace")
expect(displayNameSchema.parse("  Alice  ")).toBe("Alice")
expect(() => displayNameSchema.parse("x".repeat(51))).toThrow()
expect(bioSchema.parse("  hello  ")).toBe("hello")
expect(() => bioSchema.parse("x".repeat(301))).toThrow()
expect(isUrlWithinPrefix("https://cdn.test/avatars/u1/a.webp", "https://cdn.test/avatars/u1/")).toBe(true)
expect(isUrlWithinPrefix("https://evil.test/avatars/u1/a.webp", "https://cdn.test/avatars/u1/")).toBe(false)
```

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm test -- lib/auth-security.test.ts`

Expected: FAIL because `lib/auth-security.ts` does not exist.

- [ ] **Step 3: Implement the helpers**

Implement Zod schemas with display-name length `1..50` and bio maximum `300`. Implement `safeRedirectTarget(value, fallback)` by resolving against a fixed local origin, requiring the original value to start with `/`, rejecting `//`, backslashes, cross-origin results, and control characters, then returning canonical pathname/search/hash. Implement `isUrlWithinPrefix` by comparing parsed protocol, host, and pathname prefix.

- [ ] **Step 4: Use the redirect helper**

Replace the raw `URLSearchParams.get("redirect")` result in `auth-form.tsx` with `safeRedirectTarget(...)`. Use the same sanitized value for password/OTP navigation and social `callbackURL`.

- [ ] **Step 5: Verify GREEN and commit**

```bash
npm test -- lib/auth-security.test.ts
git add lib/auth-security.ts lib/auth-security.test.ts components/auth/auth-form.tsx
git commit -m "fix: validate auth redirects and profile fields"
```

Expected: all helper tests PASS.

### Task 3: Make Redis security operations atomic

**Files:**
- Modify: `lib/redis.ts`
- Create: `lib/redis.test.ts`

- [ ] **Step 1: Write failing adapter tests**

Create a fake Redis command object and assert that:

```ts
const storage = createRedisSecondaryStorage(fakeRedis, "test")
await storage.increment("rate", 60)
expect(fakeRedis.eval).toHaveBeenCalledWith(expect.stringContaining("INCR"), 1, "test:rate", 60)

await storage.getAndDelete("verification")
expect(fakeRedis.eval).toHaveBeenCalledWith(expect.stringContaining("DEL"), 1, "test:verification")
```

Also assert `get`, `set` with TTL, `set` without TTL, and `delete` consistently prepend the environment-aware prefix.

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm test -- lib/redis.test.ts`

Expected: FAIL because the factory and atomic methods do not exist.

- [ ] **Step 3: Implement the adapter factory**

Export `createRedisSecondaryStorage(client, prefix)`. Implement `increment` with one Lua script that calls `INCR` and applies `EXPIRE` only when the returned count is `1`. Implement `getAndDelete` with one Lua script that reads and deletes the value atomically. Build the default prefix from `REDIS_PREFIX`, falling back to `inspira:${NODE_ENV}` so environments cannot share rate-limit/session keys accidentally.

- [ ] **Step 4: Verify GREEN and commit**

```bash
npm test -- lib/redis.test.ts
git add lib/redis.ts lib/redis.test.ts .env.example
git commit -m "fix: make Redis auth storage atomic"
```

### Task 4: Harden email delivery and Better Auth configuration

**Files:**
- Modify: `lib/email.ts`
- Create: `lib/email.test.ts`
- Modify: `lib/auth.ts`
- Create: `lib/user-provisioning.ts`
- Create: `lib/user-provisioning.test.ts`

- [ ] **Step 1: Write failing email and handle tests**

Test that production without `RESEND_API_KEY` throws, development without it chooses console delivery, and `otpSubject("登录", "123456")` does not contain `123456`. Test handle candidates for normalized ASCII names, non-ASCII fallback, maximum length, and distinct stable fallback suffixes.

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm test -- lib/email.test.ts lib/user-provisioning.test.ts`

Expected: FAIL because the delivery-mode and provisioning helpers are absent.

- [ ] **Step 3: Implement safe email behavior**

Allow OTP console output only when `NODE_ENV !== "production"`. In production, missing `RESEND_API_KEY` throws a configuration error. Set the subject to `Inspira ${label}验证码` without the OTP value; keep the OTP inside the HTML body only.

- [ ] **Step 4: Implement idempotent provisioning**

Generate a bounded list of handle candidates: normalized base, base plus the last eight user-id characters, and `user_` plus the full user id. For each candidate run one Prisma transaction that updates the handle, upserts organization slug `personal-${user.id}`, and upserts the owner membership. Retry only Prisma `P2002` conflicts involving `handle`; rethrow every other error.

- [ ] **Step 5: Harden Better Auth options**

In `lib/auth.ts`:

```ts
handle: { type: "string", required: false, input: false }
bio: { type: "string", required: false, validator: { input: bioSchema } }
```

Add a global `before` auth middleware that normalizes/validates `name`, rejects client-supplied `handle`, and allows `image` updates only when the authenticated user's current `publicUrl("avatars/<userId>/")` prefix matches. Add a SHA-256 keyed Redis limit for OTP-send and password-reset endpoints so one email cannot be targeted from rotating IPs. Set `emailAndPassword.revokeSessionsOnPasswordReset` to `true`. Replace the old `allocateHandle` loop and organization create block with `provisionPersonalUser(user)`.

- [ ] **Step 6: Verify GREEN and commit**

```bash
npm test -- lib/email.test.ts lib/user-provisioning.test.ts lib/auth-security.test.ts lib/redis.test.ts
npm run typecheck
git add lib/email.ts lib/email.test.ts lib/auth.ts lib/user-provisioning.ts lib/user-provisioning.test.ts
git commit -m "fix: harden auth provisioning and OTP delivery"
```

### Task 5: Enforce sessions in server layouts

**Files:**
- Create: `lib/require-session.ts`
- Modify: `app/(app)/layout.tsx`
- Modify: `app/projects/[id]/layout.tsx`
- Create: `proxy.ts`
- Delete: `middleware.ts`

- [ ] **Step 1: Add the authoritative session guard**

Implement a server-only `requireSession()` that calls `auth.api.getSession({ headers: await headers() })`, redirects to `/login` when absent, and returns the verified session otherwise.

- [ ] **Step 2: Guard both private layout trees**

Make both layouts async and call `await requireSession()` before reading project data or rendering navigation. Keep the proxy cookie check only as an early redirect optimization.

- [ ] **Step 3: Migrate the deprecated file convention**

Move middleware behavior to `proxy.ts`, rename the exported function to `proxy`, and preserve all matchers. Include pathname plus search string in the generated local `redirect` parameter.

- [ ] **Step 4: Verify and commit**

```bash
npm run typecheck
npm run build
git add lib/require-session.ts 'app/(app)/layout.tsx' 'app/projects/[id]/layout.tsx' proxy.ts middleware.ts
git commit -m "fix: validate sessions in protected layouts"
```

Expected: build succeeds without the middleware deprecation warning.

### Task 6: Replace direct avatar uploads with verified image processing

**Files:**
- Create: `lib/avatar.ts`
- Create: `lib/avatar.test.ts`
- Modify: `lib/storage/keys.ts`
- Modify: `app/api/upload/avatar/route.ts`
- Modify: `app/(app)/account/page.tsx`
- Modify: `next.config.mjs`

- [ ] **Step 1: Write failing image tests**

Use Sharp to generate an in-memory 800 by 600 PNG. Assert `processAvatar` returns WebP, dimensions no greater than 512 by 512, and a square crop. Assert invalid bytes and images over the configured pixel limit reject. Assert versioned keys differ and managed-old-key extraction only accepts `avatars/<same-user>/...` URLs.

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm test -- lib/avatar.test.ts`

Expected: FAIL because `lib/avatar.ts` and versioned key helpers are absent.

- [ ] **Step 3: Implement image processing and keys**

Decode with Sharp using a 16-megapixel input limit, auto-rotate, crop/resize to 512 by 512 without enlargement where possible, strip metadata, and encode WebP at quality 82. Generate keys as `avatars/${userId}/avatar-${randomUUID()}.webp`.

- [ ] **Step 4: Implement the authenticated multipart route**

Require a real session, reject missing or oversized `Content-Length`, parse one `File`, enforce non-empty size up to 5 MB, consume a per-user Redis upload limit, process the real bytes, and upload the WebP with `public-read`. Call `auth.api.updateUser` with `returnHeaders: true` so Better Auth updates its session state; copy returned `Set-Cookie` headers to the JSON response. Delete the new object on update failure and best-effort delete the previous managed avatar after success.

- [ ] **Step 5: Update the account client and Next image config**

Send `FormData` directly to `/api/upload/avatar`; remove the browser OSS PUT and the second `updateUser` call. Check every response error, update local state, then call `useSession().refetch({ query: { disableCookieCache: true } })`. Remove global `images.unoptimized` and allow the configured OSS/CDN host plus Google and GitHub avatar hosts through `remotePatterns`.

- [ ] **Step 6: Verify GREEN and commit**

```bash
npm test -- lib/avatar.test.ts
npm run typecheck
npm run build
git add lib/avatar.ts lib/avatar.test.ts lib/storage/keys.ts app/api/upload/avatar/route.ts 'app/(app)/account/page.tsx' next.config.mjs
git commit -m "fix: verify and process avatar uploads"
```

### Task 7: Implement real password management

**Files:**
- Create: `lib/password.ts`
- Create: `lib/password.test.ts`
- Create: `app/api/account/security/route.ts`
- Create: `components/auth/password-block.tsx`
- Create: `components/auth/password-block.test.tsx`
- Modify: `app/(app)/account/page.tsx`

- [ ] **Step 1: Write failing password validation tests**

Assert passwords shorter than 8 or longer than 128 fail, mismatched confirmation fails, and valid matching passwords pass. In a jsdom component test, mock the security endpoint and Better Auth client; assert credential accounts call `changePassword` with `revokeOtherSessions: true`, while passwordless accounts request and verify an email reset OTP.

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm test -- lib/password.test.ts components/auth/password-block.test.tsx`

Expected: FAIL because the password modules do not exist.

- [ ] **Step 3: Add the security-state endpoint**

Validate the current session, query only the current user's credential account, and return `{ hasPassword: Boolean(account?.password) }` with `Cache-Control: no-store`.

- [ ] **Step 4: Implement the password component**

For credential accounts, collect current/new/confirmation values and call `authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })`. For passwordless accounts, send `authClient.emailOtp.requestPasswordReset({ email })`, collect OTP/new/confirmation, then call `authClient.emailOtp.resetPassword({ email, otp, password: newPassword })` and return to login because reset revokes sessions. Handle loading, cooldown, generic errors, success toast, and cancellation. Remove the hard-coded “30 days ago” text.

- [ ] **Step 5: Replace only the old password block**

Import the new component into the account page and delete the local fake `PasswordBlock`/`PwField` implementations. Do not modify the WeChat binding state or markup.

- [ ] **Step 6: Verify GREEN and commit**

```bash
npm test -- lib/password.test.ts components/auth/password-block.test.tsx
npm run typecheck
git add lib/password.ts lib/password.test.ts app/api/account/security/route.ts components/auth/password-block.tsx components/auth/password-block.test.tsx 'app/(app)/account/page.tsx'
git commit -m "feat: implement secure password management"
```

### Task 8: Add database indexes and finish verification

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260628_auth_profile_indexes/migration.sql`
- Modify: `AGENTS.md`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add query-path indexes**

Add indexes for `Session.userId`, `Account.userId`, `Member.userId`, `Invitation.[organizationId,status]`, `Project.[organizationId,deletedAt]`, `ProjectMember.userId`, and `AuditLog.[organizationId,createdAt]`. Mirror them with explicit `CREATE INDEX` statements in the migration.

- [ ] **Step 2: Update repository guidance**

Remove stale claims that there is no database or real authentication. Document `npm test` and `npm run typecheck`, the private-bucket/public-avatar rule, and the requirement that server routes validate sessions and resource ownership.

- [ ] **Step 3: Run the full verification gate**

```bash
npx prisma validate
npm run lint
npm run typecheck
npm test
npm run build
git diff --check
```

Expected: every command exits 0, all tests pass, and the build does not skip type validation.

- [ ] **Step 4: Smoke-test the real workflows**

Run `npm run dev`, then verify login redirect, password change, passwordless password setup, avatar upload, avatar refresh in sidebar/topbar, logout, and rejection of unauthenticated account/upload requests. Confirm invalid image bytes, oversized uploads, and malicious redirect values are rejected.

- [ ] **Step 5: Commit final performance and documentation changes**

```bash
git add prisma/schema.prisma prisma/migrations/20260628_auth_profile_indexes/migration.sql AGENTS.md CLAUDE.md
git commit -m "chore: finalize auth delivery safeguards"
```
