# MCP Server + OAuth 2.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose a read-only OAuth 2.1–protected MCP server at `/api/mcp` with discovery, bilingual consent UI, and connected-agent management so users can connect personal AI agents (e.g., Muse) to read their own posture assessments and build corrective posture programs.

**Architecture:** Better Auth `1.7.32` (`jwt`, `@better-auth/mcp`, `@better-auth/cimd`) serves OAuth 2.1 authorization, dynamic client registration, CIMD, and RFC 9728 / RFC 8414 discovery metadata. A stateless `@modelcontextprotocol/server@2.6.0` endpoint at `POST /api/mcp` (supporting both 2025 Streamable HTTP and 2026-07-28 clients) wraps `createAssessmentsService` directly via `requireMcpAuth`, enforces immediate revocation via an active-consent DB check, rate-limits per user, and strips photo/landmark/overlay fields unless `posture:photos` is granted.

**Tech Stack:** Next.js `16.5.3`, Better Auth `1.7.32`, `@better-auth/mcp@1.7.32`, `@better-auth/cimd@1.7.32`, `@better-auth/oauth-provider@1.7.32`, `@modelcontextprotocol/server@2.6.0`, Drizzle ORM `0.45.4` (Neon + PGlite), Vitest `5.1.2`.

**Spec:** `docs/superpowers/specs/2027-01-01-mcp-oauth-design.md`

## Global Constraints

- Exact pinned versions: `better-auth@1.7.32`, `@better-auth/mcp@1.7.32`, `@better-auth/cimd@1.7.32`, `@better-auth/oauth-provider@1.7.32`, `@modelcontextprotocol/server@2.6.0`.
- Reuse `createAssessmentsService(getDb(), getBlobStorage())` (`listForUser`, `getForUser`, `compareForUser`) as-is; never write new posture ownership queries and never accept `userId` from tool arguments.
- No write scopes or write MCP tools in v1; existing cookie-based `/api/assessments*` routes remain cookie-only (reject MCP bearer tokens).
- Keep `src/db/schema/auth.ts` and `LOCAL_PGLITE_SCHEMA_DDL` in `src/db/index.ts` in strict parity.
- Every new UI string must exist in both `src/lib/i18n/en.ts` and `src/lib/i18n/he.ts` (Hebrew strings must contain Hebrew characters and identical placeholders).
- Keep CSP/security headers in `next.config.ts` intact.

## Review Focus

1. **Immediate revocation of already-issued JWTs**: Revoking an agent in Settings must reject an existing, unexpired JWT on the very next `/api/mcp` call with HTTP 401.
2. **Scope stripping across ALL 4 tools**: Tokens with `posture:read` only must never leak `photoUrl`, `photoProxyUrl`, `frontThumbnailUrl`, `blobPathname`, `autoLandmarks`, `worldLandmarks`, `manualOverrides`, `faceBlurBox`, or `overlays` in `list_assessments`, `get_assessment`, `compare_assessments`, or `get_score_trend`.
3. **Cross-user UUID guessing**: User A calling `get_assessment` or `compare_assessments` with User B's assessment UUID must receive a not-found error (`isError: true`), identical to REST 404.
4. **OAuth login redirect preservation**: Unauthenticated user redirected to `/login?client_id=...&sig=...` must resume to `/oauth/consent` after email/password sign-in or sign-up instead of being bounced to `/`.
5. **Cookie route isolation**: Sending an MCP bearer JWT to `/api/assessments` without a session cookie must return 401.

---

### Task 1: OAuth & JWKS Schema + Better Auth MCP Configuration

**Files:**
- Modify: `src/db/schema/auth.ts`
- Modify: `src/db/schema/index.ts`
- Modify: `src/db/index.ts` (`LOCAL_PGLITE_SCHEMA_DDL`)
- Modify: `src/lib/auth.ts`
- Modify: `src/lib/auth-client.ts`
- Test: `src/lib/mcp/__tests__/mcp-oauth.test.ts`

**Interfaces:**
- Produces:
  - Schema tables in `src/db/schema/auth.ts` & `index.ts`: `jwks`, `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion`.
  - Constants/helpers in `src/lib/auth.ts`: `MCP_SCOPES`, `MCP_DEFAULT_SCOPES`, `getMcpResourceUrl(baseURL?: string): string`, `createAuth(dbInstance?, opts?)` wired with `disabledPaths: ['/token']`, `jwt({ disableSettingJwtHeader: true })`, `mcp(...)`, `cimd(...)`.
  - `authClient` in `src/lib/auth-client.ts` with `oauthProviderClient()`.

- [ ] **Step 1:** Write failing schema + Better Auth MCP discovery & dynamic client registration test in `src/lib/mcp/__tests__/mcp-oauth.test.ts`.
- [ ] **Step 2:** Run `npx vitest run src/lib/mcp/__tests__/mcp-oauth.test.ts` and verify failure.
- [ ] **Step 3:** Add the 8 tables to `src/db/schema/auth.ts`, export in `src/db/schema/index.ts`, add matching DDL to `LOCAL_PGLITE_SCHEMA_DDL` in `src/db/index.ts`, configure `jwt`, `mcp`, `cimd` in `src/lib/auth.ts`, and add `oauthProviderClient()` to `src/lib/auth-client.ts`.
- [ ] **Step 4:** Re-run `npx vitest run src/lib/mcp/__tests__/mcp-oauth.test.ts src/lib/__tests__/schema-and-auth.test.ts` and verify pass.

### Task 2: Well-Known Discovery Routes + OAuth Login/Consent Flow

**Files:**
- Create: `src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts`
- Create: `src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts`
- Create: `src/app/.well-known/openid-configuration/[[...path]]/route.ts`
- Create: `src/app/oauth/consent/page.tsx`
- Create: `src/components/auth/OAuthConsentCard.tsx`
- Modify: `src/app/(auth)/login/page.tsx`
- Modify: `src/app/(auth)/signup/page.tsx`
- Modify: `src/components/auth/AuthForm.tsx`
- Test: `src/components/auth/__tests__/oauth-consent-ui.test.tsx`

**Interfaces:**
- Consumes: `getAuth()`, `authClient`, `useI18n()`.
- Produces:
  - Public CORS-enabled `GET` / `HEAD` / `OPTIONS` discovery routes under `/.well-known/*`.
  - `/oauth/consent` page + `OAuthConsentCard` component showing client name/URI, plain-language scopes (`posture:read` checked by default; `posture:photos` unchecked opt-in when requested), Approve/Deny calling `authClient.oauth2.consent`.

- [ ] **Step 1:** Add failing tests for well-known route handlers and `OAuthConsentCard` (renders client & scopes, `posture:photos` unchecked by default, Approve sends selected scopes subset, Deny sends `accept: false`).
- [ ] **Step 2:** Run tests and verify failure.
- [ ] **Step 3:** Implement the three `/.well-known/*` routes, update `/login`, `/signup`, `AuthForm` to preserve OAuth query params & defer redirect when Better Auth returns an OAuth redirect URL, and build `/oauth/consent` + `OAuthConsentCard`.
- [ ] **Step 4:** Run tests and verify pass.

### Task 3: Stateless Read-Only MCP Endpoint, Tools, Active-Consent Gate, Rate Limiter & Logging

**Files:**
- Create: `src/lib/mcp/scopes.ts` (scope parsing, active-consent verification, connected-agent list/revoke service)
- Create: `src/lib/mcp/rate-limit.ts` (per-user sliding-window rate limiter)
- Create: `src/lib/mcp/tools.ts` (4 read-only tools wrapping `createAssessmentsService`, payload sanitization, structured payload-free logger, `createPostureMcpServer`)
- Create: `src/lib/mcp/handler.ts` (testable `createPostureMcpRouteHandler` wiring `requireMcpAuth`, active-consent gate, rate limiting, and `createMcpHandler` supporting 2025 + 2026-07-28)
- Create: `src/app/api/mcp/route.ts` (`POST` + `OPTIONS` CORS preflight for browser MCP clients)
- Create: `src/app/api/mcp/agents/route.ts` (cookie-authenticated `GET` list connected agents + `DELETE` revoke agent)
- Test: `src/lib/mcp/__tests__/mcp-oauth.test.ts` (expanded end-to-end OAuth + MCP tests)

**Interfaces:**
- Consumes: `createAssessmentsService(db, storage)`, `getAuth()`, `requireMcpAuth`, `createMcpHandler`, `McpServer`, `requireSession`.
- Produces:
  - `POST /api/mcp` with 4 tools: `list_assessments`, `get_assessment`, `compare_assessments`, `get_score_trend`.
  - `GET /api/mcp/agents` and `DELETE /api/mcp/agents` for `/settings`.

- [ ] **Step 1:** Write failing end-to-end integration tests covering: unauthenticated 401 + `WWW-Authenticate` challenge, full DCR + PKCE + consent + token exchange + all 4 MCP tools (2025 and 2026-07-28), cross-user isolation, scope stripping (`posture:read` vs `posture:photos`), consent deny, immediate revocation invalidating active JWT, per-user rate limit 429, and cookie route `/api/assessments` rejecting MCP bearer tokens.
- [ ] **Step 2:** Run tests and verify failure.
- [ ] **Step 3:** Implement `scopes.ts`, `rate-limit.ts`, `tools.ts`, `handler.ts`, `/api/mcp/route.ts`, and `/api/mcp/agents/route.ts`.
- [ ] **Step 4:** Run tests and verify pass.

### Task 4: Settings Page, Dashboard Entry Point, Header Nav & Bilingual i18n (EN/HE)

**Files:**
- Modify: `src/lib/i18n/en.ts`
- Modify: `src/lib/i18n/he.ts`
- Create: `src/components/settings/ConnectedAgentsSettings.tsx`
- Create: `src/app/settings/page.tsx`
- Modify: `src/components/layout/AppHeader.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/proxy.ts`
- Test: `src/components/settings/__tests__/settings-ui.test.tsx`

**Interfaces:**
- Consumes: `GET /api/mcp/agents`, `DELETE /api/mcp/agents`, `useI18n()`, `getServerSession()`.
- Produces: `/settings` page linked as "AI Agents" in `AppHeader` + subtle "Connect AI Agent (MCP)" pill on Dashboard, with copyable MCP URL, program-building starter prompts, client tabs, and Connected Agents list with immediate Revoke.

- [ ] **Step 1:** Add failing tests for `ConnectedAgentsSettings` (copy URL, program-building starter prompts, client tabs, list & Revoke) and `/settings` proxy redirect.
- [ ] **Step 2:** Run tests and verify failure.
- [ ] **Step 3:** Add EN/HE i18n keys, build `ConnectedAgentsSettings` and `/settings/page.tsx`, update `AppHeader`, `page.tsx`, and `proxy.ts`.
- [ ] **Step 4:** Run `i18n.test.tsx`, `settings-ui.test.tsx`, `auth-ui.test.tsx`, `dashboard.test.tsx` and verify pass.

### Task 5: README Documentation & Full Verification

**Files:**
- Modify: `README.md` (add "Connect your AI agent (MCP)" section: endpoint URL, scopes, how to revoke)

- [ ] **Step 1:** Update `README.md`.
- [ ] **Step 2:** Run full verification suite: `npm test`, `npm run typecheck`, `npm run build`.
- [ ] **Step 3:** Verify git status/diff and commit cleanly on `feat/mcp-oauth`.
