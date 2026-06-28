# Auth and Profile Hardening Design

## Scope

Harden the completed login, registration, session, profile, password, email, and avatar flows. The existing WeChat binding placeholder is intentionally unchanged.

## Authentication Boundaries

- Add atomic Redis `increment` and `getAndDelete` operations so Better Auth rate limits and one-time verification values remain correct across concurrent processes.
- Accept post-login redirects only when they are local application paths beginning with one `/`; reject protocol-relative, absolute, and executable URLs.
- Keep middleware as an optimistic redirect, but validate the real Better Auth session in both protected server layouts before rendering private content.
- Make `handle` unavailable to generic client input. Validate and normalize editable profile fields on the server.

## Password Flow

The account page will inspect linked account providers. Credential users can change their password by supplying the current password. Users without a credential password use the existing email OTP verification flow before setting one. Successful changes revoke other sessions. All errors remain generic enough to avoid leaking account state.

## Avatar Flow

Replace browser-to-OSS PUT uploads with one authenticated server upload endpoint. The endpoint accepts multipart form data, enforces a 5 MB request-level limit, decodes the file as an actual image, removes metadata, resizes it to at most 512 by 512 pixels, and stores WebP output. Keys include a random version so browser and CDN caches cannot serve stale avatars.

After storage succeeds, the endpoint updates the user image in the database. If the database update fails, it deletes the new object. After success, it best-effort deletes the previous managed avatar. The bucket remains private by default while avatar objects use `public-read`.

## Registration Consistency

Handle allocation uses bounded unique-constraint retries rather than check-then-write loops. Personal organization creation is idempotent and uses a stable user-derived slug. Failures are logged with enough context for repair without logging credentials or OTP values.

## Email and Configuration

Missing Resend configuration may print an OTP only in development. Production treats missing mail configuration as an error. OTP values are removed from email subjects.

## Verification

Add Vitest for pure validation and security helpers, Redis adapter behavior, and registration helpers where isolation is practical. Add working ESLint and `typecheck`/`test` scripts. CI-equivalent local verification is `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Next production builds must no longer ignore TypeScript errors.

