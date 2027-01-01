# MCP Server + OAuth 2.1 — Design Specification

**Date:** 2027-01-01  
**Issue:** [#1 — MCP server + OAuth: let users connect their AI agent to read their own posture data](https://github.com/dorimon-1/posture-analyzer/issues/1)  
**Target Stack:** Next.js `16.5.3` (App Router, TypeScript strict), Better Auth `1.7.32`, `@better-auth/mcp@1.7.32`, `@better-auth/cimd@1.7.32`, `@better-auth/oauth-provider@1.7.32`, `@modelcontextprotocol/server@2.6.0`, Drizzle ORM `0.45.4` (Neon / PGlite)

---

## 1. Intent & Why

Let every user connect their personal AI agent (e.g., Muse, Claude, ChatGPT, Cursor, or any MCP client) to Posture Analyzer over OAuth 2.1 + MCP so the agent can read **only that user's** posture assessments and **build a personalized corrective exercise / mobility program** (and adjust it over time as new scans come in).

Posture Analyzer itself remains **100% zero-LLM** — the user brings their own AI agent, and Posture Analyzer acts as a secure, read-only, user-scoped data provider.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **OAuth 2.1 Authorization Server via Better Auth MCP**: Enable `jwt({ disableSettingJwtHeader: true })`, `mcp(...)` (with both CIMD and unauthenticated Dynamic Client Registration), and `cimd(...)` in `src/lib/auth.ts`, plus Next.js `/.well-known/*` discovery routes.
2. **Broad MCP client compatibility**: Expose stateless Streamable HTTP at `POST /api/mcp` via `@modelcontextprotocol/server@2.6.0` supporting both **2025 Streamable HTTP** and **2026-07-28** protocol clients.
3. **Health-data scope separation**:
   - `posture:read` (default): scores, 10 biomechanical deviations, severities, directions, degrees, findings, warnings, trends, comparisons. **No photos, landmarks, or overlays.**
   - `posture:photos` (opt-in only, unchecked by default): photo URLs and landmark/overlay data.
   - Standard OAuth/OIDC support scopes (`openid`, `offline_access`) allowed for client compatibility; **no write scopes** in v1.
4. **Zero new ownership queries**: Reuse `createAssessmentsService(getDb(), getBlobStorage())` (`listForUser`, `getForUser`, `compareForUser`) as-is, passing only the verified token's `sub` (`userId`). Never accept `userId` from tool arguments.
5. **Immediate revocation**: Revoking a connected agent in `/settings` deletes its consent and revokes/deletes its OAuth tokens, and `/api/mcp` verifies an active `oauthConsent` record for `(userId, clientId)` on every request so already-issued JWTs stop working immediately.
6. **Agent-agnostic, program-focused UX (EN + HE RTL)**:
   - `/oauth/consent`: Plain-language scope review matching PostureCheck's auth card; `posture:photos` is unchecked by default when requested.
   - `/settings`: Copyable MCP Server URL (`https://<domain>/api/mcp`), one-click starter prompts focused on building & iterating a personalized corrective posture program, quick setup tabs (Muse, Claude/Cursor, MCP Inspector), and a Connected Agents list with immediate **Revoke**.
   - Entry points: **AI Agents** nav link in `AppHeader` + subtle **Connect AI Agent (MCP)** pill on the Dashboard.
7. **Security & observability**: Audience-bound JWTs (`resource: <baseURL>/api/mcp`), per-user sliding-window rate limiting (HTTP 429 + `Retry-After`), structured payload-free tool-call logging (`userId`, `tool`, `timestamp`), unchanged cookie-based REST routes (MCP bearer tokens cannot authenticate against `/api/assessments*`).

### Non-Goals (Out of Scope for v1)
- Write tools (create/update/delete assessments, photo uploads).
- Webhooks or push notifications to agents.
- Agent marketplace/directory listings.
- Built-in LLM calls inside Posture Analyzer.

---

## 3. Architecture & Approaches

### Selected Approach: Unified Better Auth MCP + Active-Consent Gate + Service Wrapper
- **Auth & Discovery**:
  - `src/lib/auth.ts`: Add `disabledPaths: ['/token']`, `jwt({ disableSettingJwtHeader: true })`, `mcp({ loginPage: '/login', consentPage: '/oauth/consent', resource: `${baseURL}/api/mcp`, scopes: ['openid', 'offline_access', 'posture:read', 'posture:photos'], allowDynamicClientRegistration: true, allowUnauthenticatedClientRegistration: true, clientRegistrationDefaultApplicationType: 'infer', clientRegistrationDefaultScopes: ['openid', 'offline_access', 'posture:read', 'posture:photos'] })`, and `cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' })`.
  - Add `oauthProviderClient()` to `src/lib/auth-client.ts`, and update `/login` & `/signup` (`AuthForm`) so OAuth sign-in flows carry `oauth_query` and resume cleanly to `/oauth/consent`.
  - Expose `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/api/mcp`, `/.well-known/oauth-authorization-server/api/auth`, `/.well-known/oauth-authorization-server`, and `/.well-known/openid-configuration` with public CORS headers (`Access-Control-Allow-Origin: *`).
- **Database Schema (Dual Parity)**:
  - Add `jwks`, `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion` (matching `@better-auth/mcp@1.7.32` & `jwt` schemas) to both `src/db/schema/auth.ts` (exported from `src/db/schema/index.ts` for Drizzle/Neon) and `LOCAL_PGLITE_SCHEMA_DDL` in `src/db/index.ts`.
- **MCP Endpoint (`src/app/api/mcp/route.ts`)**:
  - Stateless `createMcpHandler` from `@modelcontextprotocol/server@2.6.0` (accepting both 2025 Streamable HTTP and 2026-07-28 clients).
  - Protected with `requireMcpAuth(getAuth(), handler, { resource, requiredScopes: ['posture:read'], challengeScopes: ['posture:read'] })`.
  - Inside the authenticated handler:
    1. Extract `userId = claims.sub`, `clientId = claims.azp ?? claims.client_id`, and granted scopes from `claims.scope`.
    2. **Immediate revocation check**: Query `oauthConsent` for `(userId, clientId)` and verify the consent still exists and still grants every scope used (specifically `posture:read`, and `posture:photos` only if both token and active consent include it). Reject with HTTP `401` + RFC 9728 `WWW-Authenticate` if revoked.
    3. **Per-user rate limit**: Sliding-window limiter per `userId` (default 60 req/min); return HTTP `429` with `Retry-After` on limit exceeded.
    4. **Structured logging**: Log `{ event: 'mcp_tool_call', userId, tool, timestamp }` (never payloads or health data) on every tool invocation.
- **Four Read-Only MCP Tools** (`src/lib/mcp/tools.ts`):
  1. `list_assessments({ limit?, from?, to? })` — calls `service.listForUser(userId)`; filters `trend` by optional ISO date bounds `from`/`to`, sorts newest-first (or respects slice up to `limit`, default 20, max 100), and returns `{ assessments: [{ id, takenAt, label, overallScore, deviationsCount }], total, disclaimer }`. Never returns `frontThumbnailUrl`.
  2. `get_assessment({ id })` — validates UUID, calls `service.getForUser(userId, id)`. Returns `isError` not-found if null (same cross-user isolation as REST API). Returns score, label, notes, takenAt, globalWarnings, all 10 deviations (`id, title, severity, detected, direction, metricDeg, absMetricDeg, secondaryMetrics, deduction, findingText, primaryView, warnings, usedManualOverrides` — stripping `overlays` unless `posture:photos`), and omits `views` (photo URLs, blobPathname, landmarks, faceBlurBox) completely unless `posture:photos` is granted.
  3. `compare_assessments({ a, b })` — validates both UUIDs, calls `service.compareForUser(userId, a, b)`. Returns summary metadata for `baseline` and `followUp` (no photo URLs/landmarks/overlays unless `posture:photos`) plus `comparison` (`scoreDelta`, `deviationsCountDelta`, per-deviation deltas & improved/worsened/unchanged status).
  4. `get_score_trend({ from?, to? })` — calls `service.listForUser(userId)`, filters chronological `trend` oldest-first by optional `from`/`to`, calls `service.getForUser(userId, item.id)` for each matched assessment to assemble both the `overallScore` time series and the per-deviation severity & `metricDeg` series (oldest first, zero photo/landmark fields).
  - Every tool description clearly instructs the LLM caller when to use it, notes that the data supports building and refining a personalized corrective posture/mobility exercise program, and states that results are a screening assessment, not a medical diagnosis.
- **Settings & Revocation API (`src/app/api/mcp/agents/route.ts` & `/settings`)**:
  - Cookie-authenticated (`requireSession`) routes to list the signed-in user's connected OAuth agents (joining `oauthConsent` + `oauthClient` metadata) and revoke a connected agent (`DELETE /api/mcp/agents?consentId=...` or `POST`), deleting the user's `oauthConsent` row and deleting/revoking all `oauthRefreshToken` and `oauthAccessToken` rows for `(userId, clientId)` in a transaction.
  - `/settings` protected in `src/proxy.ts`, renders `ConnectedAgentsSettings` with copyable MCP URL, program-building starter prompts, client tabs, and connected agents list with Revoke.

### Rejected Alternatives
- **Stateless JWT check only (no DB consent check)**: Fails immediate revocation; tokens remain valid until expiry (up to 1 hour).
- **Vendor-specific "Connect to Muse" button only**: Breaks portability across MCP clients and couples to vendor deep-link schemes.
- **Strict `legacy: "reject"` only**: Rejects 2025 Streamable HTTP clients such as current MCP Inspector / agents; user chose to allow 2025 clients alongside 2026-07-28.

---

## 4. Verification Criteria
1. Fresh MCP client discovery (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), dynamic client registration (`/api/auth/oauth2/register`), OAuth PKCE flow (login + consent), and calling all 4 tools end-to-end.
2. Cross-user isolation: User A's token calling `get_assessment` / `compare_assessments` with User B's assessment UUID returns not-found (and `list_assessments` / `get_score_trend` return only User A's rows).
3. Scope stripping: Token with `posture:read` only receives zero photo URLs, `blobPathname`, landmarks, or overlays in every tool response; token with `posture:photos` receives photo URLs & landmarks in `get_assessment`.
4. Immediate revocation: Revoking a connected agent immediately causes its previously valid JWT access token to fail with `401` on `/api/mcp`.
5. Consent approve/deny: Approving subsets scopes cleanly (`posture:photos` off by default); denying returns `access_denied`.
6. Cookie routes (`/api/assessments*`) reject MCP bearer tokens (still require cookie session).
7. Existing test suite + new tests pass (`npm test`), `npm run typecheck` passes, `npm run build` passes, and `README.md` documents "Connect your AI agent (MCP)".
