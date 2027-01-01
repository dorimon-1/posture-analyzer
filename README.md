# Posture Analyzer

Private, **zero-LLM**, **100% free-tier** standing posture assessment web application. Upload four standing views (front, back, left side, right side), run pose landmarking directly in the browser via MediaPipe WASM, review and fine-tune landmarks interactively, receive a deterministic 0–100 biomechanical posture score across 10 postural deviations, track progress over time, compare assessments side-by-side, and export multi-page PDF reports—all without any AI/LLM API calls or paid infrastructure.

## Highlights

- **Zero LLM / Zero Paid APIs**: 100% deterministic client-side pose landmarking (`@mediapipe/tasks-vision` WASM) + shared TypeScript biomechanical scoring engine (`src/lib/posture/`), re-verified authoritatively on the server.
- **Privacy First**:
  - Automatic face blur (full oval or eye strip) is **ON by default** and baked permanently onto the JPEG in browser canvas before upload.
  - Private per-user photo storage (`users/<userId>/...`) behind authenticated session checks and ownership verification on every route.
  - Strict Content-Security-Policy, `X-Content-Type-Options: nosniff`, and `Referrer-Policy` headers.
- **10 Biomechanical Deviations**: Upper Body Rotation, Lower Body Rotation, Thoracic Misalignment, Head Tilt, Rounded Shoulders, Forward Head, Shoulder Imbalance, Hip Imbalance, Knee Alignment, and Swayback Posture—with severity bands (`normal`, `mild`, `moderate`, `severe`), directional findings, annotated vector overlays, and optional educational notes.
- **Longitudinal Tracking & PDF Export**: Score history trend chart, search/filter/sort dashboard, side-by-side baseline vs. follow-up comparison, inline landmark editing without photo re-upload, and client-side `@react-pdf/renderer` report export.
- **Free-Tier Architecture**:
  - Plain `<img>` elements (no `next/image` on user photos) → **0 Vercel Image Optimization quota**.
  - Client-side WASM CV and client-side PDF generation → minimal serverless compute.
  - `scripts/copy-mediapipe-wasm.mjs` copies only `vision_wasm_*` runtime files (excluding `mask_tracker*`), and `next.config.ts` excludes `./public/mediapipe/**` from serverless function tracing.

## Local Development (Zero Config)

Requires Node.js >= 22.

```bash
npm install
npm run dev
```

No external database or cloud storage account is needed locally:
- **Database**: Defaults to file-backed PGlite at `.local-db/pglite` (auto-initialized with DDL on first query when `DATABASE_URL` is unset in dev, or via `DATABASE_URL=pglite://.local-db/pglite`).
- **Blob Storage**: Defaults to local filesystem storage at `.local-blobs/` (`STORAGE_DRIVER=local`).
- **Auth**: Better Auth runs with email/password enabled out of the box (optional Google/GitHub OAuth buttons appear automatically when credentials are configured).
- **MediaPipe WASM**: `npm install` runs `postinstall` (`node scripts/copy-mediapipe-wasm.mjs`) to populate `public/mediapipe/wasm/`.

Open `http://localhost:3000`, sign up, and create your first assessment.

> See `.env.example` for all supported environment variables.

## Production Deployment (Vercel Hobby + Neon + Vercel Blob)

This app is engineered to run completely on free tiers: **Vercel Hobby**, **Neon Postgres** (via Vercel Marketplace), and **Vercel Blob (Private Store)**.

### 1. Provision Neon Postgres (Vercel Marketplace)

1. In your Vercel project, go to **Storage → Create Database → Neon**.
2. **Disable Preview Branching** and **disable the Neon OIDC beta** during setup so the integration provisions standard `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) connection strings and stays comfortably within Neon free-tier branch/compute limits.
3. Push the Drizzle schema using the **unpooled** connection string (`drizzle.config.ts` automatically prefers `DATABASE_URL_UNPOOLED`):
   ```bash
   DATABASE_URL_UNPOOLED="postgresql://..." npm run db:push
   ```

### 2. Provision Vercel Blob (Private Store)

1. In Vercel **Storage**, create a **Private** Vercel Blob store and connect it to the project.
2. Configure the following environment variables in Vercel:
   - `STORAGE_DRIVER=vercel`
   - `BLOB_STORE_ID` — your private Blob store ID (used for OIDC-native signed URLs/tokens on Vercel)
   - `BLOB_WEBHOOK_PUBLIC_KEY` — public key for verifying `@vercel/blob/client` presigned upload callbacks
   - `BLOB_READ_WRITE_TOKEN` — (optional if OIDC-native token exchange is active; required for local/non-OIDC access to Vercel Blob)

### 3. Configure Authentication & App URL

Set these environment variables in Vercel (Production):

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled Neon connection string (runtime queries) |
| `DATABASE_URL_UNPOOLED` | Migrations | Direct Neon connection string (`npm run db:push`) |
| `STORAGE_DRIVER` | Yes | Set to `vercel` |
| `BLOB_STORE_ID` | Yes | Private Vercel Blob store ID |
| `BLOB_WEBHOOK_PUBLIC_KEY` | Yes | Private Vercel Blob webhook verification key |
| `BETTER_AUTH_SECRET` | Yes | Random 32+ char secret (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | Yes | Your canonical production URL (e.g. `https://your-app.vercel.app`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional | Enables "Continue with Google" |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | Enables "Continue with GitHub" |
| `NEXT_PUBLIC_MEDIAPIPE_MODEL_URL` | Optional | Custom mirror for `pose_landmarker_heavy.task` |

## Testing & Verification

```bash
# Run unit, API integration (PGlite + LocalFS), PDF, and React component tests
npm test

# TypeScript strict typecheck
npm run typecheck

# Production build (works cleanly without DATABASE_URL or Blob secrets)
npm run build
```

## Architecture Overview

- `src/lib/posture/` — Pure, deterministic biomechanical geometry, pose validation, 10-deviation scoring engine, face-blur box math, overlay builder, comparison engine, and educational copy.
- `src/lib/cv/` — Client-side EXIF-aware image preprocessing, MediaPipe Pose Landmarker WASM loader, and client-side canvas face-blur baker.
- `src/db/` — Drizzle ORM PostgreSQL schema (Better Auth tables + `assessments`, `assessment_views`, `assessment_deviations`) and lazy multi-driver connector (`neon` / `pg` / `pglite`).
- `src/lib/storage/` — Swappable `BlobStorage` abstraction (`VercelPrivateBlobStorage` and `LocalFsBlobStorage`) with strict per-user pathname enforcement.
- `src/app/api/` — Authenticated REST endpoints (`/api/assessments/**`, `/api/uploads/**`, `/api/auth/[...all]`).
- `src/lib/pdf/` — Lazy client-side `@react-pdf/renderer` document generator and high-DPI canvas overlay baker.

## Connect your AI agent (MCP)

Posture Analyzer remains **100% zero-LLM**, while letting each user connect their own personal AI agent (such as Muse, Claude, ChatGPT, Cursor, or MCP Inspector) via a **read-only MCP server** authenticated with OAuth 2.1 so the agent can read their assessments and build a personalized corrective exercise program.

- **MCP Endpoint URL**: `https://<your-domain>/api/mcp` (supports Streamable HTTP for both 2025 and 2026-07-28 MCP clients)
- **Discovery & Client Registration**: Automatic RFC 9728 (`/.well-known/oauth-protected-resource`) and RFC 8414 (`/.well-known/oauth-authorization-server/api/auth`) discovery, plus CIMD and dynamic client registration (`/api/auth/oauth2/register`).
- **Scopes (Read-Only)**:
  - `posture:read` *(default)* — scores, all 10 biomechanical deviations (severity, direction, angle, finding text), warnings, trends, and comparisons. **Never includes photo URLs, landmarks, or overlays.**
  - `posture:photos` *(opt-in, unchecked by default on the consent screen)* — face-blurred photo URLs and pose landmark coordinates.
  - No write scopes exist in v1; agents cannot create, edit, delete, or upload anything, and MCP bearer tokens cannot access cookie-authenticated REST routes.
- **Available Tools**: `list_assessments`, `get_assessment`, `compare_assessments`, and `get_score_trend`.
- **Setup & Starter Prompts**: Open **AI Agents** (`/settings`) in the app to copy your MCP endpoint URL or ready-to-paste starter prompts for building and adjusting a corrective posture program.
- **Revoking Access**: Go to **AI Agents** (`/settings`) and click **Revoke** next to any connected agent. Revocation deletes the OAuth consent and tokens and **immediately** invalidates active access tokens on `/api/mcp`.

## Disclaimer

This application provides educational posture estimation based on 2D photographic landmarks and deterministic geometric rules. It is **not** a medical device and does not provide clinical diagnoses or treatment advice.
