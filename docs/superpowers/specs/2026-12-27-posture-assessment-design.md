# Posture Assessment Web App — Design Specification

**Date:** 2026-12-27  
**Reference Report:** `Your_posture_score_is_73.3_.pdf` (22-page 4-view posture report)  
**Target Stack:** Next.js `16.5.3` (App Router, TypeScript, Tailwind CSS v4), React `19.3.1`, `@mediapipe/tasks-vision@0.10.35`, Drizzle ORM `0.45.4` + Neon Postgres, `@vercel/blob@3.0.1` (Private Store), Better Auth `1.7.32`, `@react-pdf/renderer@4.9.2`

---

## 1. Intent & Why

This application reproduces and upgrades the 4-photo standing posture assessment workflow illustrated in `Your_posture_score_is_73.3_.pdf` as a private, persistent, longitudinal web app operating with **zero LLM usage** and **100% within Vercel Hobby + Neon + Vercel Blob free tiers**.

In addition to matching the reference report's 10 postural checks, annotated skeletal overlays, ideal-posture reference diagrams, directional findings, curated educational explanations, and overall percentage score, the design resolves concrete defects observed in the reference PDF and adds longitudinal tracking:

- **Fixes missing PDF images**: The reference PDF failed to embed background photos on 7 of 10 deviation pages (pages 9, 10, 12, 14, 16, 18, 20), leaving floating vectors over gray boxes. Baking overlays onto JPEGs on an HTML5 `<canvas>` before client-side PDF assembly guarantees every photo renders.
- **Fixes pagination & TOC bugs**: The reference PDF sliced the cover 2×2 photo grid onto page 2, clipped item `10.` to `0. Swayback posture` in the Contents list, and spilled 1–2 orphan bullets onto 9 mostly blank pages. Explicit `@react-pdf/renderer` layout sizing produces a crisp 1-deviation-per-page report (~13 pages for 10 deviations).
- **Adds transparency & precision**: Every deviation shows exact signed degrees (`°`), severity classification, camera-roll/stance advisories, a collapsible "Within normal range" section, and an interactive manual landmark editor (6–14 key anatomical dots per view) that recalculates scores synchronously (`< 1 ms`) without re-uploading photos.
- **Adds longitudinal history & comparison**: Users view their posture score trend over time, filter/sort past assessments, inspect full historical reports, re-export PDFs anytime, and compare any two assessments side by side with per-deviation degree deltas.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Zero LLM anywhere**: 100% deterministic client-side pose landmarking (`@mediapipe/tasks-vision@0.10.35`), pure TypeScript biomechanical geometry, deterministic template findings, and static curated educational copy (with an optional toggle to hide educational copy for a measurement-only view).
2. **100% free tier on Vercel Hobby**: Stay safely inside every Dec 2026 Hobby quota (Vercel Functions/Transfer, Vercel Blob Private Store, Neon Postgres, zero Image Optimization quota consumption).
3. **Privacy-first photo handling**: Face blur is applied on the client **before** photos leave the browser (default ON), MediaPipe runs locally in WASM with telemetry-free `0.10.35`, and photos are stored in a `private` Blob store gated behind per-user Better Auth sessions.
4. **Full longitudinal frontend**: Dashboard with trend chart and filterable/sortable history, guided 4-photo New Assessment wizard with framing/swap checks and manual landmark drag-editing, Full Assessment Report with inline editing & PDF export, and Side-by-Side Comparison view.
5. **Frictionless local dev & testing**: Clean `BlobStorage` interface (`VercelBlobStorage` + `LocalFsBlobStorage`) and multi-driver Drizzle DB factory (Neon `Pool` in prod, `node-postgres` for local Postgres, `@electric-sql/pglite` in-memory Postgres for Vitest) so development and automated tests require zero live cloud credentials.

### Non-Goals
- Real-time video or live webcam pose streaming (static 4-photo assessment only).
- AI-generated coaching, personalized exercise programs, or LLM chat.
- Clinical medical diagnosis, HIPAA BAA compliance, or multi-tenant clinic/therapist billing seats.
- Public unauthenticated share links for assessments (all data is private to the authenticated account).

### Anti-Goals
- **No LLM API calls or generative text** at runtime or build time.
- **No proxying normal UI `<img>` loads through Vercel Serverless Functions** (would double-count bytes against the tight 10 GB Hobby Fast Origin Transfer cap).
- **No Next.js `<Image>` optimization on user posture photos** (would burn the 5,000/mo Hobby transform limit and return HTTP 402 on overrun).
- **No `@mediapipe/tasks-vision >= 1.0.0`** (ships a non-disableable telemetry logger posting to `https://odml.pa.googleapis.com/v1/log`).
- **No reliance on Vercel Blob `onUploadCompleted` webhooks for DB persistence** (cannot reach `localhost` without a tunnel; persist via explicit authenticated `POST /api/assessments`).
- **No headless Chromium / Puppeteer / Playwright on serverless functions** for PDF generation (exceeds 250 MB bundle limit and burns CPU quota).

---

## 3. Global Constraints

All implementation tasks must respect these verified Dec 2026 constraints verbatim:

- **Zero LLM**: Zero LLM SDKs, prompts, or generative endpoints. All findings and educational bullets are deterministic TypeScript templates and static curated constants.
- **Runtime & Framework**: Node.js `>= 22`, Next.js `16.5.3` (App Router, Turbopack, TypeScript strict), React `19.3.1`, Tailwind CSS v4.
- **Pinned Core Dependencies**:
  - `@mediapipe/tasks-vision@0.10.35` (telemetry-free; `runningMode: 'IMAGE'`; `pose_landmarker_heavy.task` default, `full` fallback; never `lite`).
  - `@vercel/blob@3.0.1` (`access: 'private'`).
  - `drizzle-orm@0.45.4` (avoid `1.0.0-rc.*`), `drizzle-kit@0.31.11` (dev), `@neondatabase/serverless@1.2.0` (`Pool`).
  - `better-auth@1.7.32` + `@better-auth/drizzle-adapter@1.7.32`.
  - `@react-pdf/renderer@4.9.2` (client-only lazy `import()`; `'use no memo'` on PDF document components).
- **Vercel Hobby Quotas (hard 30-day pause on breach)**:
  - Serverless request body limit: **4.5 MB** → bypassed via client-direct presigned uploads.
  - Uncompressed function bundle limit: **250 MB** → `outputFileTracingExcludes: { '*': ['./public/mediapipe/**'] }` in `next.config.ts`.
  - Monthly limits: **100 GB** Fast Data Transfer, **10 GB** Fast Origin Transfer, **1M** Function Invocations, **4 CPU-hrs** Active CPU, **5,000** Image Optimizations (consume **0** by using plain `<img />` with client-resized JPEGs).
- **Vercel Blob Free Tier (`access: 'private'`)**:
  - **1 GB** storage, **10,000** Simple Ops, **2,000** Advanced Ops, **10 GB** Blob Data Transfer.
  - `del()` is **free** (0 Advanced Ops). **Never call `list()` at runtime** — track all blob pathnames in Postgres.
  - Client resizes every uploaded JPEG to max `1200px` long edge, quality `0.85` (~150–250 KB/photo, ~0.8 MB/assessment → ~1,250 stored assessments and ~500 4-photo uploads/month on Hobby).
- **Neon Free Tier**:
  - **1 GB** storage, **100 CU-hrs/mo**, scale-to-zero after 5 min (~300–600 ms wake), **10 branches** cap (disable automated Preview Branching; disable Neon Marketplace OIDC beta so `PGPASSWORD` exists for `drizzle-kit`; use `DATABASE_URL_UNPOOLED` for migrations).
- **Security & Headers**:
  - **COOP/COEP NOT enabled** (MediaPipe single-threaded WASM needs no `SharedArrayBuffer`; omitting keeps signed Blob URLs and OAuth working).
  - **CSP**: `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'`, `connect-src 'self' data: blob: https://*.private.blob.vercel-storage.com https://storage.googleapis.com https://huggingface.co https://*.hf.co`, `img-src 'self' data: blob: https://*.private.blob.vercel-storage.com` (keeping COOP/COEP omitted).
  - Next.js 16 `proxy.ts` performs UX redirect only; **every** Route Handler and Server Component validates the Better Auth session and record ownership directly.
- **Medical Disclaimer (verbatim)**: `"This report describes what the camera measured. It is not a medical diagnosis."`

---

## 4. Approaches Considered & Architectural Trade-Offs

| Decision Area | Chosen Approach | Alternatives Rejected | Rationale & Verified Trade-Offs |
|---|---|---|---|
| **Pose Estimation** | Client-side `@mediapipe/tasks-vision@0.10.35` WASM (`pose_landmarker_heavy.task`) | Python FastAPI backend; `@mediapipe/tasks-vision@1.5.0` | Zero server compute/cost, unblurred pixels never leave the device, avoids `>=1.0.0` forced telemetry. WASM (`vision_wasm_*`, ~10 MB; excluding unused 17.6 MB `mask_tracker_wasm_module_internal.wasm`) is self-hosted in `public/mediapipe/wasm/` with `max-age=31536000, immutable`. The `.task` model (~30.7 MB `heavy`) loads by default from Google/HuggingFace CDN (0 Vercel Fast Data Transfer; configurable via `NEXT_PUBLIC_MEDIAPIPE_MODEL_URL` to self-host if desired). |
| **Blob Storage & PDF Canvas CORS** | Private `@vercel/blob@3.0.1` + **Hybrid Read Path**: direct `presignUrl` GETs for UI `<img>` + same-origin authenticated `/api/assessments/[id]/photos/[view]` for PDF `<canvas>` baking | Proxying all `<img>` reads through Functions; relying on `<img crossOrigin="anonymous">` against private signed URLs | **Verified CORS finding**: Vercel Blob provides **no configurable bucket CORS policy** (official R2/Tigris migration docs confirm "No equivalent"), and loading the same cross-origin URL first in plain `<img>` and later with `crossOrigin="anonymous"` triggers Safari/Chrome cache-entry `SecurityError` tainted canvases. Using direct `presignUrl` GETs (from a server-cached `issueSignedToken({ pathname: '*', operations: ['get'] })`) for all UI browsing/comparing/editing consumes **0 Fast Origin Transfer**. Using the authenticated same-origin `/api/assessments/[id]/photos/[view]` route (with `ETag`/`If-None-Match` 304 caching) strictly for PDF canvas baking (and `STORAGE_DRIVER=local`) eliminates tainted-canvas risk and CORS console errors while spending only ~0.8 MB per explicit PDF export (~12,500 exports/mo within the 10 GB cap). |
| **Client Uploads** | `handleUploadPresigned` / `uploadPresigned` (OIDC-native) + explicit `POST /api/assessments` | Server upload via FormData; `handleUpload` static token; `onUploadCompleted` DB writes | Bypasses the 4.5 MB Hobby body limit, uses 0 Fast Data Transfer on upload, works with Vercel OIDC without long-lived tokens. Note: `handleUploadPresigned` requires `BLOB_WEBHOOK_PUBLIC_KEY` even when `onUploadCompleted` is omitted. Explicit `POST /api/assessments` after uploads resolve avoids `localhost` webhook failures. |
| **Database & Local Testing** | Neon Postgres + Drizzle ORM `0.45.4` (`neon-serverless` `Pool` in prod; `pg` or `@electric-sql/pglite` locally/tests) | `neon-http` only; Supabase; SQLite | `neon-serverless` `Pool` (Node 22 native `WebSocket`) supports interactive SQL transactions needed for atomic multi-table assessment writes/updates. Because `@neondatabase/serverless` cannot speak TCP to `localhost:5432`, swapping to `drizzle-orm/node-postgres` (`pg`) or `drizzle-orm/pglite` (in-process WASM Postgres) locally gives zero-Docker millisecond Vitest integration tests against real Postgres DDL/constraints. |
| **Authentication** | Better Auth `1.7.32` + `@better-auth/drizzle-adapter@1.7.32` | Auth.js / NextAuth v5; Clerk/Auth0; single shared passcode | NextAuth v5 never shipped GA and was absorbed by Better Auth. Better Auth stores users/sessions in our Neon Postgres ($0 seats, unlimited users), enforces clean per-user private Blob ownership, works offline locally with email/password, and unlocks Google/GitHub OAuth purely by setting env vars. |
| **PDF Generation** | Client-side `@react-pdf/renderer@4.9.2` (lazy `import()` on click) + canvas-baked JPEGs + vector `<Svg>` silhouettes | Serverless Chromium; `jspdf`; `@cantoo/pdf-lib` | Zero serverless bundle/CPU impact, declarative Flexbox layout, native pagination (`break`, `wrap={false}`, `minPresenceAhead`, `fixed` headers/footers with `pageNumber`/`totalPages`), verified React 19.3 compatibility, ~1.5–3 MB crisp selectable-text PDFs. Lazy dynamic `import()` keeps ~1.5 MB out of initial JS bundles. |

---

## 5. Data Model & API Contract

### 5.1 Database Schema (PostgreSQL via Drizzle)

#### Auth Tables (`src/db/schema/auth.ts`)
Standard Better Auth PostgreSQL tables generated for `provider: 'pg'`: `user`, `session`, `account`, `verification` (with `user.id` text PK).

#### Posture Tables (`src/db/schema/posture.ts`)

1. **`assessments`**
   - `id`: `uuid('id').defaultRandom().primaryKey()`
   - `userId`: `text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' })`
   - `label`: `text('label')` (optional, max 120 chars, e.g. `"Baseline"`, `"Week 4"`)
   - `notes`: `text('notes')` (optional, max 2000 chars)
   - `takenAt`: `timestamp('taken_at', { withTimezone: true }).notNull().defaultNow()`
   - `overallScore`: `real('overall_score').notNull()` (`0.0`..`100.0`, 1 decimal)
   - `deviationsCount`: `integer('deviations_count').notNull()` (`0`..`10`)
   - `estimatedCameraRollDeg`: `real('estimated_camera_roll_deg')` (nullable)
   - `globalWarnings`: `jsonb('global_warnings').$type<string[]>().notNull().default([])`
   - `faceBlurApplied`: `boolean('face_blur_applied').notNull().default(true)`
   - `analysisVersion`: `text('analysis_version').notNull().default('1.0')`
   - `createdAt`: `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()`
   - `updatedAt`: `timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()`
   - Index: `assessments_user_taken_idx` on `(userId, takenAt DESC)`.

2. **`assessment_views`**
   - `id`: `uuid('id').defaultRandom().primaryKey()`
   - `assessmentId`: `uuid('assessment_id').notNull().references(() => assessments.id, { onDelete: 'cascade' })`
   - `view`: `text('view').$type<ViewType>().notNull()` (`'front' | 'left_side' | 'right_side' | 'back'`)
   - `blobPathname`: `text('blob_pathname').notNull()` (relative pathname only, e.g. `users/<userId>/assessments/<draftId>/front-<rand>.jpg`; never store signed URLs)
   - `blobByteSize`: `integer('blob_byte_size').notNull()`
   - `imageWidth`: `integer('image_width').notNull()`
   - `imageHeight`: `integer('image_height').notNull()`
   - `flippedHorizontal`: `boolean('flipped_horizontal').notNull().default(false)`
   - `autoLandmarks`: `jsonb('auto_landmarks').$type<NormalizedPoint[]>().notNull()` (length 33)
   - `worldLandmarks`: `jsonb('world_landmarks').$type<WorldPoint[]>().notNull()` (length 33)
   - `manualOverrides`: `jsonb('manual_overrides').$type<Partial<Record<LandmarkIndex, ManualOverride>>>().notNull().default({})`
   - `faceBlurBox`: `jsonb('face_blur_box').$type<BlurBox | null>()`
   - `validationWarnings`: `jsonb('validation_warnings').$type<string[]>().notNull().default([])`
   - `createdAt`, `updatedAt`: `timestamptz`
   - Unique index: `assessment_views_assessment_view_uq` on `(assessmentId, view)`.

3. **`assessment_deviations`**
   - `id`: `uuid('id').defaultRandom().primaryKey()`
   - `assessmentId`: `uuid('assessment_id').notNull().references(() => assessments.id, { onDelete: 'cascade' })`
   - `deviationId`: `text('deviation_id').$type<DeviationId>().notNull()`
   - `orderIndex`: `integer('order_index').notNull()` (`1`..`10`)
   - `title`: `text('title').notNull()`
   - `severity`: `text('severity').$type<Severity>().notNull()`
   - `detected`: `boolean('detected').notNull()`
   - `direction`: `text('direction').notNull()`
   - `metricDeg`: `real('metric_deg').notNull()`
   - `absMetricDeg`: `real('abs_metric_deg').notNull()`
   - `secondaryMetrics`: `jsonb('secondary_metrics').$type<Record<string, number> | null>()`
   - `deduction`: `real('deduction').notNull()`
   - `findingText`: `text('finding_text').notNull()`
   - `primaryView`: `text('primary_view').$type<ViewType>().notNull()`
   - `overlays`: `jsonb('overlays').$type<OverlayPrimitive[]>().notNull()`
   - `warnings`: `jsonb('warnings').$type<string[]>().notNull().default([])`
   - `usedManualOverrides`: `boolean('used_manual_overrides').notNull().default(false)`
   - Unique index: `assessment_deviations_assessment_dev_uq` on `(assessmentId, deviationId)`.

### 5.2 Storage Abstraction (`BlobStorage`)

```ts
export interface BlobStreamResult {
  status: 200 | 304;
  stream: ReadableStream<Uint8Array> | null;
  contentType: string;
  etag: string | null;
}

export interface BlobStorage {
  readonly driver: 'vercel' | 'local';
  getSignedReadUrl(pathname: string, ttlSeconds?: number): Promise<string>;
  getStream(pathname: string, ifNoneMatch?: string): Promise<BlobStreamResult | null>;
  deleteMany(pathnames: string[]): Promise<void>;
}
```

- **Driver selection**: Uses `LocalFsBlobStorage` (root: `process.env.LOCAL_BLOB_DIR ?? '.local-blobs'`) when `STORAGE_DRIVER === 'local'` or (`STORAGE_DRIVER !== 'vercel'` and `!process.env.BLOB_STORE_ID` and `!process.env.BLOB_READ_WRITE_TOKEN`). Otherwise uses `VercelBlobStorage`.
- **Pathname authorization rule**: `validateUserBlobPathname(userId, pathname)` rejects any pathname containing `..`, leading `/`, null bytes, or not matching `^users/${userId}/[a-zA-Z0-9/_-]+\.jpg$`.
- **Vercel read token caching**: `VercelBlobStorage` caches one `issueSignedToken({ pathname: '*', operations: ['get'], validUntil: now + 55min })` in module memory (refreshed 5 min before expiry; `clientSigningToken` never leaves the server) and calls `presignUrl(cached, { operation: 'get', pathname, access: 'private', validUntil: now + ttlSeconds * 1000 })` (default `ttlSeconds = 600`) locally per photo.
- **Idempotent deletion**: `deleteMany` treats `BlobNotFoundError` / `ENOENT` as already-deleted success.

### 5.3 REST API Endpoints

All `/api/assessments/**` and `/api/uploads/**` routes enforce Better Auth session via `requireSession(request)` (returns `401` JSON if unauthenticated) and verify `assessment.userId === session.user.id` (returns `404` on mismatch to avoid ID enumeration).

| Method & Path | Purpose | Request | Response |
|---|---|---|---|
| `ALL /api/auth/[...all]` | Better Auth handler | Better Auth protocol | Better Auth responses |
| `GET /api/uploads/presign` | Return active upload driver for authenticated client | — | `200 { driver: 'vercel' \| 'local' }` |
| `POST /api/uploads/presign` | Authorize direct Vercel Blob upload (returns `404` when `driver === 'local'`) | Vercel `HandleUploadPresignedBody` | Vercel presigned JSON (enforcing prefix `users/${userId}/`, `['image/jpeg']`, max `2 MB`, `addRandomSuffix: true`) |
| `PUT /api/uploads/local` | Local-driver upload target (disabled when `driver === 'vercel'`, returns `404`) | `Content-Type: image/jpeg`, `?pathname=users/${userId}/...`, body `<= 2 MB` | `200 { pathname, byteSize }` |
| `POST /api/assessments` | Create assessment (authoritative server analysis) | `{ label?, notes?, takenAt?, faceBlurApplied, views: Record<ViewType, ViewUploadInput> }` (validated by Zod; all 4 `blobPathname`s checked with `validateUserBlobPathname`) | `201 { id, assessment }` (runs `analyzePosture()` server-side; atomic transaction inserts 1 assessment + 4 views + 10 deviations) |
| `GET /api/assessments` | List user's history + full trend series | `?sort=date_desc\|date_asc\|score_desc\|score_asc&search=&minScore=&maxScore=&limit=20&offset=0` | `200 { items: AssessmentSummary[], total, trend: TrendPoint[] }` (each summary includes signed front thumbnail URL) |
| `GET /api/assessments/[id]` | Full assessment detail | — | `200 AssessmentDetail` (assessment + 4 views with `photoUrl` signed GET URL & `photoProxyUrl: '/api/assessments/${id}/photos/${view}'` + 10 ordered deviations) |
| `PATCH /api/assessments/[id]` | Update metadata and/or manual landmark overrides | `{ label?, notes?, takenAt?, manualOverridesByView?: Partial<Record<ViewType, Partial<Record<LandmarkIndex, ManualOverride>>>> }` | `200 AssessmentDetail` (re-runs `analyzePosture()` server-side when overrides change; updates DB atomically; **zero Blob re-uploads**) |
| `DELETE /api/assessments/[id]` | Delete assessment + its 4 Blobs | — | `200 { deleted: true, id }` (deletes DB row via CASCADE, then `blobStorage.deleteMany(pathnames)`) |
| `GET /api/assessments/[id]/photos/[view]` | Authenticated same-origin image stream (PDF canvas + local UI) | Optional `If-None-Match` | `200` JPEG stream (`Cache-Control: private, no-cache`, `ETag`, `X-Content-Type-Options: nosniff`) or `304` |
| `GET /api/assessments/compare` | Side-by-side diff of two assessments | `?a=<uuid>&b=<uuid>` | `200 { baseline: AssessmentDetail, followUp: AssessmentDetail, comparison: AssessmentComparison }` |

---

## 6. CV Pipeline, Biomechanics, Scoring & Static Copy Spec

### 6.1 Coordinate System & Client Capture Pipeline

1. **BlazePose 33 Landmark Indices**: `0` nose; `1..3` L eye (inner/center/outer); `4..6` R eye; `7` L ear, `8` R ear; `9` L mouth, `10` R mouth; `11` L shoulder, `12` R shoulder; `13` L elbow, `14` R elbow; `15` L wrist, `16` R wrist; `23` L hip, `24` R hip; `25` L knee, `26` R knee; `27` L ankle, `28` R ankle; `29` L heel, `30` R heel; `31` L foot_index, `32` R foot_index.
2. **Mandatory Isotropic 2D Projection**: Raw MediaPipe `landmarks` use normalized `x ∈ [0, 1]` and `y ∈ [0, 1]`. Every 2D angle and distance MUST first convert via `P(lm) = { x: lm.x * aspect, y: lm.y }` where `aspect = imageWidth / imageHeight`. Guard every `atan2` denominator with `>= 1e-4` and clamp `asin` arguments to `[-1, 1]`.
3. **Unmirrored Pipeline Order (Critical)**:
   - Decode uploaded file respecting EXIF orientation (`createImageBitmap(file, { imageOrientation: 'from-image' })`); apply optional per-view `flippedHorizontal` transform if user toggles mirrored-selfie correction; resize onto working canvas (`maxEdge <= 1200px`, min recommended `480×640`).
   - Run `PoseLandmarker.detect(canvas)` (`runningMode: 'IMAGE'`, try `delegate: 'GPU'` with automatic `'CPU'` fallback) on the **unblurred** canvas.
   - Run `validateViewPose()` and `deriveFaceBlurBox()`.
   - When `faceBlurApplied` is ON, render the blur box onto the display/upload JPEG canvas (clipped blurred region with deterministic downscale-upscale pixelation fallback when `ctx.filter` is unsupported, e.g., Safari) and encode as JPEG (`quality: 0.85`). Unblurred pixels are never uploaded.

### 6.2 View Facing Verification, Framing Validation & Face-Blur Boxes

Let `torsoLen = |midHip.y - midSh.y|` (in isotropic `P` coords) and `shSpan = |P(11).x - P(12).x| / max(torsoLen, 1e-4)`:

- **Facing-Direction Rules**:
  - `front`: `shSpan >= 0.35`, `lm[11].x > lm[12].x`, `avg(vis[0,2,5]) >= 0.65`, `w[0].z < midEarW.z`. If `lm[11].x < lm[12].x && w[0].z > midEarW.z` → emit blocking issue with `suggestedSwapView: 'back'`.
  - `back`: `shSpan >= 0.35`, `lm[11].x < lm[12].x`, `w[0].z > midEarW.z` (do not rely on face `visibility` alone because MediaPipe inflates occluded face visibility). If reversed → `suggestedSwapView: 'front'`.
  - `left_side` (`facingSign = -1`, near side odd `7,11,13,15,23,25,27`): `shSpan <= 0.42` (soft warn `"Turn a full 90°"` if `> 0.35`), `lm[0].x < lm[7].x`, `w[11].z < w[12].z`, tie-breaker `lm[31].x < lm[29].x`. If reversed → `suggestedSwapView: 'right_side'`.
  - `right_side` (`facingSign = +1`, near side even `8,12,14,16,24,26,28`): `shSpan <= 0.42` (soft warn if `> 0.35`), `lm[0].x > lm[8].x`, `w[12].z < w[11].z`, tie-breaker `lm[32].x > lm[30].x`. If reversed → `suggestedSwapView: 'left_side'`.
- **Framing & Visibility Validation** (must check **both** bounds and visibility because MediaPipe extrapolates off-frame joints):
  - `detectedPoseCount === 1` (blocking if `0` or `> 1`).
  - Required landmarks: `front`: `[0,2,5,11,12,13,14,15,16,23,24,25,26,27,28]`; `back`: `[7,8,11,12,23,24,25,26,27,28]`; `left_side`: `[0,7,11,13,15,23,25,27]` (soft-check far ankle `28`); `right_side`: `[0,8,12,14,16,24,26,28]` (soft-check far ankle `27`).
  - **Blocking**: any required landmark outside `x, y ∈ [0.02, 0.98]`, or `(lm.visibility ?? 1) < 0.50`, or `minHeadY < 0.03`, or `maxAnkleY > 0.98`, or image `< 240×320`.
  - **Soft warnings**: any required landmark `vis ∈ [0.50, 0.70)`, far ankle `vis < 0.50`, body span `midAnkle.y - midEar.y` outside `[0.40, 0.92]`, or resolution below `480×640`.
- **Face-Blur Bounding Box** (normalized coords clamped to `[0, 1]`; `null` for `back`):
  - `front` (`style: 'full_face'` default): `minX..maxX` across landmarks `0..10`, `faceW = max(maxX - minX, 0.04)`, `eyeY = (lm[2].y + lm[5].y) / 2`, `mouthY = (lm[9].y + lm[10].y) / 2`, `spanY = max(mouthY - eyeY, 0.025)` → `{ x: minX - 0.25*faceW, y: eyeY - 1.15*spanY, w: 1.5*faceW, h: 2.85*spanY }`.
  - `front` (`style: 'eye_strip'` matching reference PDF p.1): `{ x: minX - 0.15*faceW, y: eyeY - 0.45*spanY, w: 1.3*faceW, h: 0.9*spanY }`.
  - `left_side` / `right_side`: `nearEar = 7 | 8`, `dx = max(|lm[0].x - lm[nearEar].x|, 0.035)`, `dy = dx * aspect` → `{ x: min(lm[0].x, lm[nearEar].x) - 0.45*dx, y: lm[nearEar].y - 1.15*dy, w: 2.1*dx, h: 2.3*dy }`.

### 6.3 Global Fixed-Tripod Camera Roll Estimator

Turning 180° from `front` to `back` on a fixed tripod negates the camera's apparent coronal roll bias `R` relative to true anatomical tilt `T` (`front = T + R`, `back = T - R`):
- `s_v = atan2(P_v(12).y - P_v(11).y, |P_v(11).x - P_v(12).x|) * 180 / π`
- `h_v = atan2(P_v(24).y - P_v(23).y, |P_v(23).x - P_v(24).x|) * 180 / π`
- `lean_f = atan2(midHip_f.x - midSh_f.x, midHip_f.y - midSh_f.y) * 180 / π`
- `lean_b = atan2(midSh_b.x - midHip_b.x, midHip_b.y - midSh_b.y) * 180 / π`
- Roll estimates (all share the exact `+R` front-view bias sign):
  - `R_sh = (s_front - s_back) / 2`, `R_hip = (h_front - h_back) / 2`, `R_lean = (lean_f - lean_b) / 2`
- If `max(|R_sh - R_hip|, |R_sh - R_lean|, |R_hip - R_lean|) <= 1.2°` and `|R_est| >= 1.0°` where `R_est = (R_sh + R_hip + R_lean) / 3`:
  - Store `estimatedCameraRollDeg = round1(R_est)`, emit global advisory `"Camera appears tilted ~X°; front/back tilt auto-compensated"`, and apply `headTilt = rawHeadTilt - R_est` when `applyRollComp !== false`.
- If any front/back pair differs by `> 3.5°` inconsistently (`max pair spread > 1.2°`), emit global warning `"Camera angle or stance shifted between front and back photos"`.

### 6.4 All 10 Postural Deviations — Formulas, Thresholds, Findings & Overlays

All 2D points use isotropic `P(lm)` with manual overrides merged (`effective = manualOverrides[i] ?? autoLandmarks[i]`), `atan2Deg(y, x)` always returns degrees (`* 180 / π`, returning `0` when `hypot(x, y) < 1e-4`), and helper lengths are guarded `>= 1e-4`: `midHip_v = midPoint(P_v(23), P_v(24))`, `midSh_v = midPoint(P_v(11), P_v(12))`, `midAnkle_v = midPoint(P_v(27), P_v(28))`, `H_torso_ls = max(|midHip_ls.y - P_ls(11).y|, 1e-4)`, `H_torso_rs = max(|midHip_rs.y - P_rs(12).y|, 1e-4)`, `H_torso_f = max(|midHip_f.y - midSh_f.y|, 1e-4)`, `legLen_v = max(|midAnkle_v.y - midHip_v.y|, 1e-4)`. Whenever any manual override touches a landmark used by a 2D+3D blended deviation (`upper_body_rotation` or `lower_body_rotation`), 3D `worldLandmarks` blending is disabled for that deviation so dragging updates the metric 1:1.

| # | `DeviationId` & Title | Exact Signed Formula (`deg`) | Normal / Mild / Mod / Severe (`\|deg\|`) | Weight | Direction Codes & Finding Templates | Primary View & PDF Overlay Primitives |
|---|---|---|---|---|---|---|
| 1 | `upper_body_rotation` **Upper body rotation** | `rL = -(P_ls(11).x - midHip_ls.x)/H_torso_ls`; `rR = +(P_rs(12).x - midHip_rs.x)/H_torso_rs`; `k = clamp(\|P_f(11).x - P_f(12).x\|/H_torso_f, 0.45, 1.0)`; `deg2D = asin(clamp((rL-rR)/k,-1,1))*180/π`. 3D (world meters, degrees): `tw_f = atan2Deg(w_f[12].z-w_f[11].z, \|w_f[11].x-w_f[12].x\|) - atan2Deg(w_f[24].z-w_f[23].z, \|w_f[23].x-w_f[24].x\|)`; `tw_b = atan2Deg(w_b[11].z-w_b[12].z, \|w_b[11].x-w_b[12].x\|) - atan2Deg(w_b[23].z-w_b[24].z, \|w_b[23].x-w_b[24].x\|)`; `deg3D = (tw_f+tw_b)/2`. Auto: `0.6*deg2D + 0.4*deg3D`; edited: `deg2D`. (`+` = left fwd). Warn if `deg2D` & `deg3D` opp sign & diff `> 5°`. | `<4.0` / `4.0–8.5` / `8.5–14.0` / `>=14.0` | `10` | `left_forward`: "Your body is rotated (twisted) with your left side forward." / `right_forward`: "...right side forward." / `neutral`: "Your upper body rotational alignment is within normal range." | `left_side` if `deg >= 0` else `right_side`. `dashed_vline` at `nearAnkle.x`; dots `[nearSh, nearHip, nearAnkle]`; red segments `nearSh-nearHip`, `nearHip-nearAnkle`. |
| 2 | `lower_body_rotation` **Lower body rotation** | `leadL = (P_ls(27).x - P_ls(28).x)/legLen_ls`; `leadR = (P_rs(28).x - P_rs(27).x)/legLen_rs`; `lead = avg(visible sides)` (skip side if far ankle `vis < 0.45`; if both sides have far ankle `vis < 0.45`, set `lead = 0` and warn). `wHipR = clamp(\|P_f(23).x-P_f(24).x\|/legLen_f, 0.16, 0.34)`; `deg2D = atan2Deg(lead, wHipR)`. 3D (world meters, degrees): `hy_f = atan2Deg(w_f[23].z-w_f[24].z, \|w_f[23].x-w_f[24].x\|)`, `hy_b = atan2Deg(w_b[24].z-w_b[23].z, \|w_b[23].x-w_b[24].x\|)`, `deg3D = (hy_f+hy_b)/2`. Auto: `0.7*deg2D + 0.3*deg3D`; edited: `deg2D`. (`+` = right fwd). Secondary: `ankleStaggerPct = \|lead\|*100`. Warn `stance_inconsistency` if `leadL * leadR < 0 && max(\|leadL\|, \|leadR\|) > 0.035`. | `<6.0` / `6.0–12.0` / `12.0–20.0` / `>=20.0` | `10` | `right_forward`: "Your right foot is ahead of your left foot. This indicates that your pelvis is rotated with your right side forward." / `left_forward`: "...left foot...left side forward." / `neutral`: "Your lower body and pelvic rotation are within normal range." | `right_side` if `deg >= 0` else `left_side`. Two full-height `dashed_vline` at `lm[27].x` and `lm[28].x`; dots `[27, 28]`; red segment `27-28`. |
| 3 | `thoracic_misalignment` **Thoracic misalignment** | `deg = (lean_f + lean_b) / 2` (`+` = right lean). | `<1.5` / `1.5–3.0` / `3.0–5.0` / `>=5.0` | `11` | `right_lean`: "Your upper body is leaning to your right." / `left_lean`: "Your upper body is leaning to your left." / `neutral`: "Your thoracic lateral alignment is within normal range." | `front`. `dashed_vline` at `midHip.x`; dots `[12, midSh, 11, 24, midHip, 23]`; red segments `12-11`, `24-23`, `midSh-midHip`. |
| 4 | `head_tilt` **Head tilt** | `front` eyes `2,5` (fallback `7,8` if either eye `vis < 0.5`). `raw = atan2Deg(P(5).y - P(2).y, \|P(2).x - P(5).x\|)`; `deg = applyRollComp ? raw - R_est : raw` (`+` = left eye higher → head tilted right). | `<2.0` / `2.0–4.5` / `4.5–7.5` / `>=7.5` | `7` | `right_tilt`: "Your left eye is higher than your right eye. This means that your head is tilted to your right side." / `left_tilt`: "Your right eye is higher than your left eye. This means that your head is tilted to your left side." / `neutral`: "Your head tilt is within normal range." | `front` (drawn on top of face blur box). Short `dashed_hline` at `midEye.y` (`x1: midEye.x - 0.12`, `x2: midEye.x + 0.12`); dots `[2, 5]`; red segment `2-5`. |
| 5 | `rounded_shoulders` **Rounded shoulders** | Frontal elbow-bow (`front`): `uL=P(13)-P(11)`, `vL=P(15)-P(13)`, `bowL=atan2Deg(+(uL×vL),uL·vL)`; `uR=P(14)-P(12)`, `vR=P(16)-P(14)`, `bowR=atan2Deg(-(uR×vR),uR·vR)`; `avgBow=(bowL+bowR)/2`. Sagittal protraction: `shL=atan2Deg(-(P_ls(11).x-P_ls(23).x),P_ls(23).y-P_ls(11).y)`, `shR=atan2Deg(+(P_rs(12).x-P_rs(24).x),P_rs(24).y-P_rs(12).y)`, `sag=(shL+shR)/2`. `deg = max(0, avgBow, sag)`. Warn asymmetry if `\|bowL-bowR\| > 5°`. | `<4.0` / `4.0–8.0` / `8.0–13.0` / `>=13.0` | `10` | `rounded_forward`: "Your shoulders are rounded forward (Rounded Shoulder Posture)." / `neutral`: "Your shoulder alignment is within normal range." | `front`. 6 dots `[12,14,16,11,13,15]`; 4 red segments `12-14`, `14-16`, `11-13`, `13-15`. |
| 6 | `forward_head` **Forward head position** | `fhpL = atan2Deg(-(P_ls(7).x-P_ls(11).x), P_ls(11).y-P_ls(7).y)`; `fhpR = atan2Deg(+(P_rs(8).x-P_rs(12).x), P_rs(12).y-P_rs(8).y)`; `deg = (fhpL + fhpR)/2` (`+` = forward, `-` = retracted). | `<8.0` / `8.0–15.0` / `15.0–23.0` / `>=23.0` (sym for retracted) | `12` | `forward`: "Your head leans forward ahead of your shoulders (Forward Head Posture)." / `retracted`: "Your head sits behind your shoulder line." / `neutral`: "Your head position over your shoulders is within normal range." | `left_side` if `\|fhpL\| >= \|fhpR\|` else `right_side`. `dashed_vline` at `nearSh.x`; dots `[nearEar, nearSh]`; red segment `nearEar-nearSh`. |
| 7 | `shoulder_imbalance` **Shoulder imbalance** | `deg = (s_front + s_back) / 2` (`+` = left higher). | `<1.5` / `1.5–3.0` / `3.0–5.0` / `>=5.0` | `9` | `left_higher`: "Your left shoulder is higher than your right shoulder." / `right_higher`: "Your right shoulder is higher than your left shoulder." / `neutral`: "Your shoulders are level within normal range." | `back`. `dashed_vline` at `midSh.x` + `dashed_hline` at `midSh.y`; dots `[11, 12]`; red segment `11-12`. |
| 8 | `hip_imbalance` **Hip imbalance** | `deg = (h_front + h_back) / 2` (`+` = left higher). | `<1.5` / `1.5–3.0` / `3.0–5.0` / `>=5.0` | `10` | `left_higher`: "Your left hip is higher than your right hip." / `right_higher`: "Your right hip is higher than your left hip." / `neutral`: "Your hips are level within normal range." | `back`. `dashed_vline` at `midHip.x` + `dashed_hline` at `midHip.y`; dots `[23, 24]`; red segment `23-24`. |
| 9 | `knee_alignment` **Varus / Valgus knees** *(dynamic title)* | `front`: `uL=P(25)-P(23)`, `vL=P(27)-P(25)`, `varusL=atan2Deg(+(uL×vL),uL·vL)`; `uR=P(26)-P(24)`, `vR=P(28)-P(26)`, `varusR=atan2Deg(-(uR×vR),uR·vR)`. (`+`=Varus, `-`=Valgus). Opp signs both `>=3.5°` → `asymmetric`; same sign with `\|avg\|>=3.0°` → bilateral `varus`/`valgus`; single leg `>=3.5°` → unilateral (`varus_left`, etc.). For bilateral/neutral, `metricDeg = (varusL + varusR)/2`; for unilateral/asymmetric, `metricDeg = \|varusL\| >= \|varusR\| ? varusL : varusR` (so `absMetricDeg = max(\|varusL\|, \|varusR\|)`). Secondary: `{ varusL, varusR }`. `back`-view sanity check uses flipped x-orientation: `varusL_b = atan2Deg(-(uL_b×vL_b),uL_b·vL_b)`, `varusR_b = atan2Deg(+(uR_b×vR_b),uR_b·vR_b)`; warn if `\|avg_front - avg_back\| > 4°`. | `<3.0` / `3.0–6.0` / `6.0–10.0` / `>=10.0` | `9` | `varus`: "Your knees bow outwards (Varus Knees or Bow Legs)." / `valgus`: "Your knees angle inwards (Valgus Knees or Knock Knees)." / unilateral & asymmetric variants / `neutral`: "Your knee alignment is within normal range." | `front`. 6 dots `[24,26,28,23,25,27]`; 4 red segments `24-26`, `26-28`, `23-25`, `25-27`. |
| 10 | `swayback_posture` **Swayback posture** *(or **Posterior pelvic shift**)* | Per side (`facingSign = -1` left, `+1` right): `u=P(hip)-P(sh)`, `v=P(ank)-P(hip)`, `bend = atan2Deg(facingSign*(u×v),u·v)`; `hipFwd = atan2Deg(facingSign*(P(hip).x-P(ank).x),P(ank).y-P(hip).y)`. `deg = (bend_L+bend_R)/2`, `hipFwdAvg = (hipFwd_L+hipFwd_R)/2`. Swayback iff `deg >= 4.0 && hipFwdAvg >= 0.5`; `posterior_pelvic_shift` (title `"Posterior pelvic shift"`) iff `deg <= -5.0 && hipFwdAvg <= -1.0`; otherwise `direction = 'neutral'`. | Swayback: `<4.0`/`4.0–8.0`/`8.0–13.0`/`>=13.0`; Opp: `5.0`/`9.0`/`14.0` | `12` | `swayback`: "Your pelvis is shifted forward, ahead of your shoulders and ankles, creating a swayback posture." / `posterior_pelvic_shift`: "Your pelvis sits behind your shoulder-to-ankle line with a forward trunk lean." / `neutral`: "Your sagittal pelvic alignment is within normal range." | `left_side` if `\|bend_L\| >= \|bend_R\|` else `right_side`. `dashed_vline` at `nearAnkle.x`; dots `[nearSh, nearHip, nearAnkle]`; red segments `nearSh-nearHip`, `nearHip-nearAnkle`. |

**Overlay Visual Style (matching reference PDF)**:
- Dashed plumb/level lines: `#1F2937` stroke with `#FFFFFF` alternating halo dash (`strokeDasharray="6 6"`, width `2px` scaled proportionally to image height).
- Connecting segments: `#EF4444`, width `2.5px` (at 1000px height).
- Landmark dots: `#FACC15` fill with `#CA8A04` `1.5px` stroke, radius `5px` (at 1000px height).

### 6.5 Overall Score, Calibration & Comparison Formulas

- **Weights sum**: `12 + 12 + 11 + 10 + 10 + 10 + 10 + 9 + 9 + 7 = 100.0`.
- **Piecewise-linear $C^0$ continuous severity intensity `s(m) ∈ [0, 1]`** for `m = absMetricDeg`, thresholds `(t0, t1, t2)`, and `tCap = t2 + (t2 - t1)` (half-open intervals matching §6.4; whenever `direction === 'neutral'`, force `severity = 'normal'`, `detected = false`, `s = 0`, `deduction = 0`):
  - `m < t0` (`normal`): `s = 0`
  - `t0 <= m < t1` (`mild`): `s = 0.35 * (m - t0) / (t1 - t0)`
  - `t1 <= m < t2` (`moderate`): `s = 0.35 + 0.35 * (m - t1) / (t2 - t1)`
  - `t2 <= m < tCap` (`severe`): `s = 0.70 + 0.30 * (m - t2) / (tCap - t2)`
  - `m >= tCap` (`severe`): `s = 1.0`
- **Score**: `score = Math.round(clamp(100 * (1 - sum(deductions_eval) / sum(weights_eval)), 0, 100) * 10) / 10` (equals `100 - sum(weight_i * s_i)` when all 10 deviations totaling weight `100` are evaluated; returns `100.0` if `sum(weights_eval) === 0`).
- **Score color bands**: `>= 85.0` green (`#16A34A`), `65.0–84.9` amber (`#D98A16`), `< 65.0` red (`#DC2626`).
- **Calibration check**: 0 deviations → `100.0%`; reference PDF's 10 mild/moderate deviations → `~75.1%`; all severe (`m >= tCap`) → `0.0%`.
- **Longitudinal comparison (`compareAssessments(baseline, followUp)`)**:
  - `scoreDelta = round1(followUp.overallScore - baseline.overallScore)`
  - `deviationsCountDelta = followUp.deviationsCount - baseline.deviationsCount`
  - Per deviation: `absDeltaDeg = round1(followUp.absMetricDeg - baseline.absMetricDeg)` (`<= -0.5°` → `'improved'`, `>= +0.5°` → `'worsened'`, within `(-0.5°, +0.5°)` → `'unchanged'`).

### 6.6 Manual Landmark Draggable Subsets & Ideal SVG Visuals

- **Draggable anchor subsets** (clamped to `[0.02, 0.98]`):
  - `front` (14): `[2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]`
  - `back` (8): `[11, 12, 23, 24, 25, 26, 27, 28]`
  - `left_side` (6): `[7, 11, 23, 25, 27, 28]`
  - `right_side` (6): `[8, 12, 24, 26, 28, 27]`
- **Shared Ideal Posture Vector Silhouettes**:
  - Pure data definitions (`viewBox="0 0 240 480"`) using **only** `path`, `line`, and `circle` primitives (no SVG `transform` attributes, ensuring identical rendering in browser DOM and `@react-pdf/renderer`).
  - 3 base silhouettes (`front`, `back`, `side_left`) plus pre-mirrored `side_right` (`x' = 240 - x`) so side diagrams always match the facing direction of the user's displayed side photo.
  - Palette: silhouette `#F1F5F9` fill / `#94A3B8` stroke; ideal plumb/level dashed guides & hollow joint rings `#10B981`.
- **Static Curated Educational Copy**:
  - Stored in `src/lib/posture/educational-copy.ts`, keyed by `DeviationId` (plus direction-specific entries for `knee_alignment` `varus` vs `valgus`, `forward_head` `forward` vs `retracted`, `swayback_posture` `swayback` vs `posterior_pelvic_shift`).
  - Each entry provides `effects: string[]` ("How does it affect you?") and `causes: string[]` ("Why did it happen?") modeled faithfully on the reference PDF's structure without any medical claims. Users can hide educational copy via a UI toggle ("Hide educational guidance" — also respected during PDF export).

---

## 7. UI Architecture & Routes

| Route | Type | Responsibilities |
|---|---|---|
| `/login`, `/signup` | Public Auth | Better Auth email/password sign-in/up + conditional Google/GitHub OAuth buttons when env vars are configured. |
| `/` | Protected Dashboard (RSC + Client) | Latest assessment hero summary, pure-SVG Posture Score Trend Chart over time, and filterable/sortable history list (search label/notes, sort by date or score, front thumbnail via direct signed URL, compare selection up to 2, View / Compare / Export PDF / Delete). |
| `/assessments/new` | Protected 4-Step Wizard (Client) | **Step 1**: Capture checklist, label/date/notes, Face Blur toggle (default ON) + front preset (`full_face` / `eye_strip`). **Step 2**: 4 view dropzones with EXIF normalization, horizontal-flip toggle, local MediaPipe detection progress, blocking/soft warnings, and 1-click view swap buttons. **Step 3**: Interactive landmark drag-editor (6–14 dots) with live synchronous score/deviation preview + Reset. **Step 4**: Bake face blur to JPEG, client-direct upload (`uploadPresigned` / local), `POST /api/assessments`, redirect to `/assessments/[id]`. |
| `/assessments/[id]` | Protected Full Report (RSC + Client) | Cover summary (color-coded score, deviation count, 2×2 photo grid, camera-roll/stance advisories), interactive `1..N` TOC + collapsible "Within normal range" section, per-deviation cards (side-by-side Ideal SVG + Annotated Photo, degrees, severity, finding, toggleable educational bullets), inline "Edit Landmarks" drawer (`PATCH`, zero re-upload), metadata editing, lazy client-side "Export PDF", "Compare", "Delete", and verbatim non-diagnostic disclaimer. |
| `/compare` | Protected Comparison (`/compare?a=&b=`) | Two assessment selectors (defaults to latest vs previous), score & deviation count delta cards, 10-deviation delta table (`Improved` / `Unchanged` / `Worsened`), and click-to-inspect side-by-side annotated photos for any selected deviation. |

### Client-Side PDF Export Structure (`@react-pdf/renderer@4.9.2`)
Triggered lazily (`await import('./export-pdf')`) on click:
1. Fetches all 4 photos via **same-origin** `/api/assessments/[id]/photos/[view]` → `createImageBitmap`.
2. Bakes 4 plain cover JPEGs + 1 annotated JPEG per detected deviation onto offscreen `<canvas>` (`height <= 1000px`, JPEG quality `0.85`).
3. Renders `<PostureReportDocument />` (`'use no memo'`):
   - **Page 1 (Cover)**: Brand header, `"Your posture score is"`, large color-coded percentage, `"N deviations found"`, date/label, camera-roll advisory if present, and 2×2 photo grid sized to fit strictly on Page 1.
   - **Page 2 (Contents)**: Properly numbered `1..N` detected deviations list (with severity & degrees) + compact "Within normal range" summary table. (When `N === 0`, shows "No significant deviations detected" + full normal metrics table.)
   - **Pages 3..(2+N)**: One page per detected deviation (`break` before each page, `wrap={false}` on side-by-side diagram/photo row and heading+bullet groups) with vector `<Svg>` Ideal Posture + canvas-baked annotated JPEG, exact degree & severity pill, finding text, and (unless measurement-only toggle is ON) "How does it affect you?" + "Why did it happen?" bullets.
   - **Final Page**: "What happens next" longitudinal tracking guidance + verbatim non-diagnostic disclaimer.
   - **Fixed Repeating Footer**: Assessment label/date on left, `Page X of Y` on right.
4. Converts via `await pdf(<PostureReportDocument ... />).toBlob()`, triggers browser download (`posture-assessment-YYYY-MM-DD.pdf`), and revokes the object URL in `finally`.

---

## 8. What Is Left to the Builder

The following choices are intentionally delegated to implementers within the constraints above:
- Exact visual theme tokens, spacing scale, typography pairings, and dark/light surface styling using Tailwind CSS v4 (must retain clear contrast and the specified score/overlay/ideal colors).
- Loading skeletons, toast notification presentation, and modal/drawer transitions.
- Exact SVG path curves for the 3 anatomical reference silhouettes (`front`, `back`, `side_left`) as long as they fit `viewBox="0 0 240 480"`, use only `path`/`line`/`circle` without `transform`, align joint centers with the green ideal plumb/level guides, and derive `side_right` via `x' = 240 - x`.
- Deployment README / Vercel dashboard setup steps (creating the Private Blob store, adding Neon Marketplace integration, disabling Preview Branching & Neon OIDC beta, setting `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`).
