# Posture Assessment Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-LLM, 100%-free-tier 4-photo standing posture assessment web app on Vercel Hobby with client-side MediaPipe pose landmarking, deterministic biomechanics scoring, manual landmark editing, longitudinal history & comparison, and faithful client-side PDF export.

**Architecture:** Next.js 16.5.3 App Router (TypeScript, Tailwind CSS v4) runs pose estimation locally in browser WASM (`@mediapipe/tasks-vision@0.10.35`) on raw unblurred photos, bakes face blur before uploading JPEGs directly to a private `@vercel/blob@3.0.1` store (with a local filesystem adapter for dev/tests), and persists authoritative server-recomputed analysis in Neon Postgres via Drizzle ORM `0.45.4` + Better Auth `1.7.32`. UI views load private photos via direct signed GET URLs (0 Fast Origin Transfer), while lazy client-side `@react-pdf/renderer@4.9.2` PDF export fetches photos through an authenticated same-origin proxy route to guarantee zero CORS canvas tainting.

**Tech Stack:** Next.js `16.5.3`, React `19.3.1`, Node.js `>= 22`, Tailwind CSS v4, `@mediapipe/tasks-vision@0.10.35`, `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `@neondatabase/serverless@1.2.0`, `@electric-sql/pglite` (dev/test), `@vercel/blob@3.0.1`, `better-auth@1.7.32`, `@better-auth/drizzle-adapter@1.7.32`, `@react-pdf/renderer@4.9.2`, `zod`, `vitest`, `@testing-library/react`.

**Spec:** `docs/superpowers/specs/2026-12-27-posture-assessment-design.md`

## Global Constraints

- **Zero LLM**: Zero LLM SDKs, prompts, or generative endpoints anywhere. All findings and educational copy are deterministic templates and static curated constants.
- **Pinned Versions**: Node.js `>= 22`, Next.js `16.5.3`, React `19.3.1`, `@mediapipe/tasks-vision@0.10.35` (telemetry-free; `runningMode: 'IMAGE'`; `pose_landmarker_heavy.task` default, `full` fallback; never `lite`), `@vercel/blob@3.0.1` (`access: 'private'`), `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `@neondatabase/serverless@1.2.0` (`Pool`), `better-auth@1.7.32`, `@better-auth/drizzle-adapter@1.7.32`, `@react-pdf/renderer@4.9.2` (client-only lazy `import()`, `'use no memo'`).
- **Vercel Hobby Quotas**: Bypass 4.5 MB body limit via client-direct presigned uploads; keep function bundle `< 250 MB` (`outputFileTracingExcludes: { '*': ['./public/mediapipe/**'] }`); exclude `mask_tracker_wasm_module_internal.wasm`; render user posture photos via plain `<img />` (0 Image Optimization quota); never call Blob `list()` at runtime; `del()` is free; resize upload JPEGs to max `1200px` long edge, quality `0.85`.
- **Privacy & Security**: Run MediaPipe on unblurred canvas first, bake face blur before upload (default ON); omit COOP/COEP headers; set CSP `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'`, `connect-src 'self' data: blob: https://*.private.blob.vercel-storage.com https://storage.googleapis.com https://huggingface.co https://*.hf.co`, `img-src 'self' data: blob: https://*.private.blob.vercel-storage.com`; validate session and ownership in every Route Handler and Server Component (never rely solely on `proxy.ts`).
- **Neon Setup**: Use `DATABASE_URL_UNPOOLED ?? DATABASE_URL` in `drizzle.config.ts`; disable automated Preview Branching and Neon OIDC beta in production.
- **Medical Disclaimer (verbatim)**: `"This report describes what the camera measured. It is not a medical diagnosis."`

## Review Focus

1. **Portrait phone photos (9:16 EXIF-rotated) causing ~1.8× angle distortion**: `analyzePosture` must scale `x` by `imageWidth / imageHeight` and `normalizeImageToCanvas` must apply EXIF orientation (`imageOrientation: 'from-image'`) before measuring dimensions — pinned by portrait-invariance test in Task 3 and EXIF orientation test in Task 4.
2. **Cross-user `blobPathname` injection & idempotent Blob deletion**: `POST /api/assessments` must reject pathnames outside `users/${userId}/` or containing `..` with `403`, and `DELETE /api/assessments/[id]` must succeed idempotently even if a Blob was already removed — pinned by ownership-prefix & missing-blob delete tests in Task 7.
3. **3D `worldLandmarks` fighting manual 2D landmark drags**: Editing landmarks on a view must disable 3D `worldLandmarks` blending for touched deviations (`upper_body_rotation`, `lower_body_rotation`) so dragging updates angles monotonically 1:1, and resetting `manualOverrides` to `{}` must restore the exact original auto score — pinned by manual-override monotonicity & reset test in Task 3.
4. **MediaPipe out-of-frame extrapolated joints & degenerate zero-length segments (`NaN`/`Infinity`)**: `validateViewPose` must block joints outside `[0.02, 0.98]` even when `visibility === 0.99`, and `analyzePosture` must guard all `atan2`/`asin` denominators (`>= 1e-4`) so scores and metrics are always finite — pinned by extrapolation test in Task 2 and degenerate-landmark test in Task 3.
5. **PDF export with 0 or 10 deviations & zero CORS canvas tainting**: `exportAssessmentPdf` must fetch photos strictly from same-origin `/api/assessments/[id]/photos/[view]`, render `10.` (never `0.`) in TOC, handle `0` deviations without blank pages, and always revoke temporary object URLs — pinned by same-origin fetch & 0/10-deviation PDF render tests in Task 13.

---

## File Structure

| File | Responsibility |
|---|---|
| `package.json`, `next.config.ts`, `postcss.config.mjs`, `tsconfig.json`, `vitest.config.ts`, `.env.example` | Pinned dependencies, Tailwind v4 PostCSS config, Turbopack tracing excludes, CSP & WASM cache headers, strict TS, Vitest config. |
| `scripts/copy-mediapipe-wasm.mjs` | `postinstall` script copying only `vision_wasm_*` from `@mediapipe/tasks-vision@0.10.35` to `public/mediapipe/wasm/` (excluding `mask_tracker*`). |
| `src/lib/posture/types.ts` | Canonical domain types (`ViewType`, `DeviationId`, `ViewPoseRecord`, `OverlayPrimitive`, `PostureAnalysisResult`, draggable landmark subsets). |
| `src/lib/posture/geometry.ts` | Isotropic 2D projection, clamped math/trigonometry guards, effective landmark merging. |
| `src/lib/posture/validate-pose.ts` | Framing bounds, visibility, facing-direction verification, and view-swap detection. |
| `src/lib/posture/face-blur.ts` | Normalized face-blur box derivation (`full_face`, `eye_strip`, side head box, `null` for `back`). |
| `src/lib/posture/thresholds.ts` | Exact deviation weights (sum = 100), `(t0, t1, t2)` thresholds, $C^0$ piecewise-linear severity intensity, score & color bands. |
| `src/lib/posture/overlays.ts` | PDF-matching `OverlayPrimitive[]` builders and overlay visual style constants. |
| `src/lib/posture/analyze.ts` | Fixed-tripod camera roll estimator and all 10 deterministic biomechanical formulas (`analyzePosture`). |
| `src/lib/posture/compare.ts` | Deterministic longitudinal diff (`compareAssessments`) with `±0.5°` deadband. |
| `src/lib/posture/educational-copy.ts` | Static curated "How does it affect you?" / "Why did it happen?" copy for all 10 deviations + verbatim disclaimer. |
| `src/lib/cv/image-preprocess.ts` | EXIF-aware canvas decode, optional horizontal flip, `1200px` resize, and client-side face-blur JPEG baker with pixelation fallback. |
| `src/lib/cv/pose-detector.ts` | Singleton `@mediapipe/tasks-vision@0.10.35` `PoseLandmarker` (`runningMode: 'IMAGE'`, `GPU` → `CPU` and `heavy` → `full` fallback). |
| `src/db/schema/{auth,posture,index}.ts`, `src/db/index.ts`, `drizzle.config.ts` | Drizzle Postgres schema (Better Auth + `assessments`, `assessment_views`, `assessment_deviations`) and Neon/`pg`/PGlite runtime factory. |
| `src/lib/{auth,auth-client,session}.ts`, `src/proxy.ts`, `src/app/api/auth/[...all]/route.ts` | Lazy Better Auth `1.7.32` server/client instances, conditional OAuth config, Next 16 `proxy.ts`, and `requireSession()`. |
| `src/lib/storage/{blob-storage,vercel-blob,local-fs-blob,client-upload}.ts`, `src/app/api/uploads/{presign,local}/route.ts` | `BlobStorage` interface, OIDC-native Vercel Blob adapter (cached read token + `presignUrl` + `handleUploadPresigned`), `.local-blobs/` adapter, and upload routes. |
| `src/lib/api/{assessment-schemas,assessments-service}.ts`, `src/app/api/assessments/**` | Zod schemas, transactional assessment service with authoritative server-side `analyzePosture`, CRUD/compare routes, and same-origin photo stream route. |
| `src/lib/visuals/ideal-silhouettes.ts`, `src/components/posture/{IdealPostureSvg,AnnotatedPhoto,LandmarkEditor}.tsx` | Shared `viewBox="0 0 240 480"` ideal vector geometries (DOM + PDF), plain-`<img>` + SVG overlay renderer, and 6–14 dot draggable landmark editor. |
| `src/components/layout/AppHeader.tsx`, `src/components/auth/AuthForm.tsx`, `src/app/(auth)/{login,signup}/page.tsx` | Navigation header and email/password + optional OAuth login/signup UI. |
| `src/components/dashboard/{ScoreTrendChart,AssessmentHistoryList}.tsx`, `src/app/page.tsx` | Dashboard with pure-SVG posture score trend chart and filterable/sortable history list. |
| `src/components/wizard/{CaptureChecklist,PhotoSlotCard,NewAssessmentWizard}.tsx`, `src/app/assessments/new/page.tsx` | Guided 4-photo capture/upload wizard with facing swap, live landmark editing, and blur-before-upload. |
| `src/components/report/{DeviationCard,AssessmentReportClient}.tsx`, `src/app/assessments/[id]/page.tsx` | Full report view with 2×2 grid, `1..N` TOC, normal accordion, inline landmark editor (`PATCH`), and educational toggle. |
| `src/components/compare/CompareClient.tsx`, `src/app/compare/page.tsx` | Side-by-side longitudinal comparison view with delta cards, 10-deviation table, and synchronized photo viewer. |
| `src/lib/pdf/{bake-overlays,PostureReportDocument,export-pdf}.ts` | Same-origin canvas overlay baking, `@react-pdf/renderer` document (`'use no memo'`), and lazy imperative PDF export. |

---

### Task 1: Project Scaffold, Config, MediaPipe WASM Copy Script & Test Harness

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `next.config.ts`, `postcss.config.mjs`, `.env.example`, `scripts/copy-mediapipe-wasm.mjs`, `src/app/layout.tsx`, `src/app/globals.css`
- Test: `scripts/__tests__/scaffold-config.test.ts`

**Interfaces:**
- Consumes: None
- Produces:
  - `copyMediaPipeWasm(srcDir: string, destDir: string): string[]` in `scripts/copy-mediapipe-wasm.mjs`
  - `getSecurityHeaders(): Array<{ key: string; value: string }>` and default `nextConfig` in `next.config.ts`

- [ ] **Step 1: Write the failing test**

```ts
// scripts/__tests__/scaffold-config.test.ts
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyMediaPipeWasm } from '../copy-mediapipe-wasm.mjs';
import nextConfig, { getSecurityHeaders } from '../../next.config';

describe('scaffold config & MediaPipe WASM copy script', () => {
  it('copies only vision_wasm_* files and excludes mask_tracker_wasm_module_internal.wasm', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-wasm-'));
    const src = path.join(tmp, 'src');
    const dest = path.join(tmp, 'dest');
    fs.mkdirSync(src);
    for (const f of [
      'vision_wasm_internal.wasm',
      'vision_wasm_internal.js',
      'vision_wasm_nosimd_internal.wasm',
      'vision_wasm_nosimd_internal.js',
      'mask_tracker_wasm_module_internal.wasm',
    ]) fs.writeFileSync(path.join(src, f), 'stub');

    const copied = copyMediaPipeWasm(src, dest);
    expect(copied.sort()).toEqual([
      'vision_wasm_internal.js',
      'vision_wasm_internal.wasm',
      'vision_wasm_nosimd_internal.js',
      'vision_wasm_nosimd_internal.wasm',
    ]);
    expect(fs.existsSync(path.join(dest, 'mask_tracker_wasm_module_internal.wasm'))).toBe(false);
  });

  it('configures outputFileTracingExcludes, /(.*) security headers, immutable WASM caching, and CSP without COEP', async () => {
    expect(nextConfig.outputFileTracingExcludes?.['*']).toContain('./public/mediapipe/**');
    const headers = getSecurityHeaders();
    const csp = headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(csp).toContain("'unsafe-inline'");
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).toContain('https://*.private.blob.vercel-storage.com');
    expect(csp).toContain('https://*.hf.co');
    expect(headers.some((h) => h.key === 'Cross-Origin-Embedder-Policy')).toBe(false);
    const routeHeaders = await nextConfig.headers!();
    const globalRule = routeHeaders.find((r) => r.source === '/(.*)');
    expect(globalRule?.headers.some((h) => h.key === 'Content-Security-Policy')).toBe(true);
    const wasmRule = routeHeaders.find((r) => r.source === '/mediapipe/:path*');
    expect(wasmRule?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'public, max-age=31536000, immutable',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run scripts/__tests__/scaffold-config.test.ts`
Expected: FAIL because project files and modules do not exist yet.

- [ ] **Step 3: Create project scaffold, pinned `package.json`, `next.config.ts`, `postcss.config.mjs`, and `scripts/copy-mediapipe-wasm.mjs`**

- `package.json`: pin exact versions from Global Constraints (`next@16.5.3`, `react@19.3.1`, `react-dom@19.3.1`, `@mediapipe/tasks-vision@0.10.35`, `@vercel/blob@3.0.1`, `drizzle-orm@0.45.4`, `@neondatabase/serverless@1.2.0`, `better-auth@1.7.32`, `@better-auth/drizzle-adapter@1.7.32`, `@react-pdf/renderer@4.9.2`, `zod`, `pg`; devDeps: `drizzle-kit@0.31.11`, `@electric-sql/pglite`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `tailwindcss`, `@tailwindcss/postcss`, `typescript`, `@types/node`, `@types/react`, `@types/pg`). Scripts: `postinstall: "node scripts/copy-mediapipe-wasm.mjs"`, `dev`, `build`, `test: "vitest run"`, `db:generate`, `db:migrate`, `db:push`.
- `scripts/copy-mediapipe-wasm.mjs`: export `copyMediaPipeWasm(srcDir, destDir)` filtering filenames matching `/^vision_wasm_.*\.(wasm|js)$/` (excluding `mask_tracker*`), and run CLI copy when executed directly (`node_modules/@mediapipe/tasks-vision/wasm` → `public/mediapipe/wasm`).
- `next.config.ts`: export `getSecurityHeaders()` returning CSP (`script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'`, `connect-src 'self' data: blob: https://*.private.blob.vercel-storage.com https://storage.googleapis.com https://huggingface.co https://*.hf.co`, `img-src 'self' data: blob: https://*.private.blob.vercel-storage.com`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (NO COOP/COEP); set `outputFileTracingExcludes: { '*': ['./public/mediapipe/**'] }`, and in `headers()` apply `getSecurityHeaders()` to `/(.*)` and `Cache-Control: public, max-age=31536000, immutable` to `/mediapipe/:path*`.
- `postcss.config.mjs`: register `plugins: { '@tailwindcss/postcss': {} }` for Tailwind CSS v4.
- `tsconfig.json` (`strict: true`, `@/*` → `./src/*`), `vitest.config.ts` (`plugins: [react()]` from `@vitejs/plugin-react`, alias `@`, default `environment: 'node'`), `.env.example` (all Neon, Blob, Better Auth, `STORAGE_DRIVER`, `NEXT_PUBLIC_MEDIAPIPE_MODEL_URL` keys), and base `src/app/layout.tsx` + `src/app/globals.css` (`@import "tailwindcss";`). Add `.local-blobs/`, `.local-db/`, `public/mediapipe/wasm/` to `.gitignore`.

- [ ] **Step 4: Install dependencies & run test to verify it passes**

Run: `npm install && npx vitest run scripts/__tests__/scaffold-config.test.ts`
Expected: `postinstall` populates `public/mediapipe/wasm/` (4 files, no `mask_tracker*`) and tests PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts next.config.ts postcss.config.mjs .env.example .gitignore scripts/ src/app/layout.tsx src/app/globals.css
git commit -m "chore: scaffold Next.js 16 app, pinned deps, CSP config, and MediaPipe WASM copy script"
```

---

### Task 2: Posture Domain Types, Isotropic Geometry, Pose Validation & Face-Blur Box

**Files:**
- Create: `src/lib/posture/types.ts`, `src/lib/posture/geometry.ts`, `src/lib/posture/validate-pose.ts`, `src/lib/posture/face-blur.ts`, `src/lib/posture/__tests__/fixtures.ts`
- Test: `src/lib/posture/__tests__/validate-pose.test.ts`, `src/lib/posture/__tests__/face-blur.test.ts`

**Interfaces:**
- Consumes: None
- Produces:
  - `src/lib/posture/types.ts`: `ViewType`, `LandmarkIndex`, `Severity`, `DeviationId`, `NormalizedPoint`, `WorldPoint`, `ManualOverride`, `BlurBox`, `FrontBlurStyle`, `ViewPoseRecord`, `OverlayPrimitive`, `DeviationResult`, `PostureAnalysisResult`, `ViewValidationIssue` (`{ code: string; message: string }`), `ViewValidationResult` (`{ valid: boolean; blockingErrors: ViewValidationIssue[]; warnings: ViewValidationIssue[]; suggestedSwapView: ViewType | null }`), `DRAGGABLE_LANDMARKS_BY_VIEW`, `CANONICAL_DEVIATION_IDS`
  - `src/lib/posture/geometry.ts`: `Point2D`, `toIsotropic(pt: { x: number; y: number }, aspect: number): Point2D`, `clamp(v: number, min: number, max: number): number`, `atan2Deg(y: number, x: number): number`, `midPoint(a: Point2D, b: Point2D): Point2D`, `cross2D(u: Point2D, v: Point2D): number`, `dot2D(u: Point2D, v: Point2D): number`, `resolveEffectiveLandmarks(record: ViewPoseRecord): NormalizedPoint[]`
  - `src/lib/posture/validate-pose.ts`: `validateViewPose(record: ViewPoseRecord, detectedPoseCount?: number): ViewValidationResult`
  - `src/lib/posture/face-blur.ts`: `deriveFaceBlurBox(view: ViewType, lm: NormalizedPoint[], aspect: number, frontStyle?: FrontBlurStyle): BlurBox | null`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/posture/__tests__/validate-pose.test.ts
import { describe, it, expect } from 'vitest';
import { validateViewPose } from '../validate-pose';
import { makeSyntheticView } from './fixtures'; // helper building clean 33-landmark neutral pose

describe('validateViewPose', () => {
  it('passes valid front, back, left_side, and right_side full-body views', () => {
    for (const view of ['front', 'back', 'left_side', 'right_side'] as const) {
      const res = validateViewPose(makeSyntheticView(view), 1);
      expect(res.valid).toBe(true);
      expect(res.blockingErrors).toHaveLength(0);
    }
  });

  it('blocks when 0 or >1 poses are detected', () => {
    expect(validateViewPose(makeSyntheticView('front'), 0).valid).toBe(false);
    expect(validateViewPose(makeSyntheticView('front'), 2).valid).toBe(false);
  });

  // Review Focus #4: MediaPipe extrapolates off-frame joints with high visibility
  it('blocks required landmark outside [0.02, 0.98] even when visibility is 0.99', () => {
    const view = makeSyntheticView('front');
    view.autoLandmarks[27] = { x: 0.55, y: 1.04, z: 0, visibility: 0.99 };
    const res = validateViewPose(view, 1);
    expect(res.valid).toBe(false);
    expect(res.blockingErrors.some((e) => e.code === 'out_of_frame')).toBe(true);
  });

  it('detects swapped front/back and suggests swap view using x-order and world.z', () => {
    const backInFrontSlot = { ...makeSyntheticView('back'), view: 'front' as const };
    const res = validateViewPose(backInFrontSlot, 1);
    expect(res.valid).toBe(false);
    expect(res.suggestedSwapView).toBe('back');
  });

  it('detects swapped left_side/right_side and suggests swap view', () => {
    const rightInLeftSlot = { ...makeSyntheticView('right_side'), view: 'left_side' as const };
    const res = validateViewPose(rightInLeftSlot, 1);
    expect(res.valid).toBe(false);
    expect(res.suggestedSwapView).toBe('right_side');
  });

  it('emits soft warning (not blocking) when required landmark visibility is in [0.50, 0.70)', () => {
    const view = makeSyntheticView('front');
    view.autoLandmarks[25].visibility = 0.6;
    const res = validateViewPose(view, 1);
    expect(res.valid).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});

// src/lib/posture/__tests__/face-blur.test.ts
import { describe, it, expect } from 'vitest';
import { deriveFaceBlurBox } from '../face-blur';
import { makeSyntheticView } from './fixtures';

describe('deriveFaceBlurBox', () => {
  it('returns null for back view', () => {
    const back = makeSyntheticView('back');
    expect(deriveFaceBlurBox('back', back.autoLandmarks, 0.75)).toBeNull();
  });

  it('returns clamped [0,1] boxes for front (full_face & eye_strip) and side views', () => {
    const front = makeSyntheticView('front');
    const full = deriveFaceBlurBox('front', front.autoLandmarks, 0.75, 'full_face')!;
    const strip = deriveFaceBlurBox('front', front.autoLandmarks, 0.75, 'eye_strip')!;
    expect(full.h).toBeGreaterThan(strip.h);
    for (const box of [full, strip]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(1);
      expect(box.y + box.h).toBeLessThanOrEqual(1);
    }
    const side = makeSyntheticView('left_side');
    const sideBox = deriveFaceBlurBox('left_side', side.autoLandmarks, 0.75)!;
    expect(sideBox.w).toBeGreaterThan(0.05);
    expect(sideBox.h).toBeGreaterThan(0.05);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/posture/__tests__/validate-pose.test.ts src/lib/posture/__tests__/face-blur.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement types, geometry, validation, face-blur, and shared test fixture**

- `src/lib/posture/types.ts`: define all types matching Spec §5–6, `CANONICAL_DEVIATION_IDS` (ordered 1..10), and `DRAGGABLE_LANDMARKS_BY_VIEW` (`front`: 14, `back`: 8, `left_side`: 6, `right_side`: 6).
- `src/lib/posture/geometry.ts`: implement isotropic projection `P(lm) = { x: lm.x * aspect, y: lm.y }`, `atan2Deg(y, x)` guarding `hypot(x, y) < 1e-4` → `0`, `clamp`, `midPoint`, `cross2D`, `dot2D`, and `resolveEffectiveLandmarks(record)` merging `manualOverrides` over `autoLandmarks`.
- `src/lib/posture/validate-pose.ts`: implement exact Spec §6.2 checks (pose count, min resolution `240×320` blocking / `480×640` soft warn, required landmarks bounds `[0.02, 0.98]` + `visibility >= 0.50`, `minHeadY >= 0.03`, `maxAnkleY <= 0.98`, body span `[0.40, 0.92]`, facing-direction & swap suggestion for all 4 views).
- `src/lib/posture/face-blur.ts`: implement exact Spec §6.2 `full_face`, `eye_strip`, and side head boxes clamped to `[0, 1]`.
- `src/lib/posture/__tests__/fixtures.ts`: reusable synthetic 33-landmark helpers (`makeSyntheticView`, `makeSyntheticQuad`, and `rotateView2D(view, rollDeg)` which simulates a camera clockwise roll of `rollDeg` by rotating 2D isotropic image coordinates counter-clockwise around `(0.5 * aspect, 0.5)` by `rollDeg`, producing `+rollDeg` front-view bias in `estimateCameraRoll`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/posture/__tests__/validate-pose.test.ts src/lib/posture/__tests__/face-blur.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/posture/
git commit -m "feat(posture): add types, isotropic geometry, pose validation, and face-blur box derivation"
```

---

### Task 3: Biomechanics Analysis Engine, Camera Roll Compensation, Scoring, Overlays, Comparison & Static Copy

**Files:**
- Create: `src/lib/posture/thresholds.ts`, `src/lib/posture/overlays.ts`, `src/lib/posture/analyze.ts`, `src/lib/posture/compare.ts`, `src/lib/posture/educational-copy.ts`
- Test: `src/lib/posture/__tests__/analyze.test.ts`, `src/lib/posture/__tests__/compare.test.ts`

**Interfaces:**
- Consumes: Task 2 (`types.ts`, `geometry.ts`)
- Produces:
  - `src/lib/posture/thresholds.ts`: `DEVIATION_WEIGHTS`, `DEVIATION_THRESHOLDS`, `severityIntensity(absDeg, t0, t1, t2): number`, `classifySeverity(absDeg, t0, t1, t2): Severity`, `computeOverallScore(items: Array<{ weight: number; deduction: number }>): number`, `getScoreBand(score: number): 'green' | 'amber' | 'red'`
  - `src/lib/posture/overlays.ts`: `OVERLAY_STYLE` (`{ dashDark: '#1F2937'; dashLight: '#FFFFFF'; segmentColor: '#EF4444'; dotFill: '#FACC15'; dotStroke: '#CA8A04' }`), `buildDeviationOverlays(id: DeviationId, direction: string, primaryView: ViewType, lm: NormalizedPoint[]): OverlayPrimitive[]`
  - `src/lib/posture/analyze.ts`: `CameraRollEstimate` (`{ estimatedRollDeg: number | null; rollSh: number; rollHip: number; rollLean: number; isConsistent: boolean; warnings: string[] }`), `estimateCameraRoll(front: ViewPoseRecord, back: ViewPoseRecord): CameraRollEstimate`, `analyzePosture(views: Record<ViewType, ViewPoseRecord>, opts?: { applyRollComp?: boolean }): PostureAnalysisResult`
  - `src/lib/posture/compare.ts`: `DeviationComparisonStatus` (`'improved' | 'unchanged' | 'worsened'`), `DeviationDelta` (`{ id: DeviationId; title: string; primaryView: ViewType; baselineDeg: number; followUpDeg: number; baselineAbsDeg: number; followUpAbsDeg: number; absDeltaDeg: number; baselineSeverity: Severity; followUpSeverity: Severity; status: DeviationComparisonStatus }`), `AssessmentComparison` (`{ scoreDelta: number; deviationsCountDelta: number; deviations: DeviationDelta[] }`), `compareAssessments(baseline: { overallScore: number; deviationsCount: number; deviations: DeviationResult[] }, followUp: { overallScore: number; deviationsCount: number; deviations: DeviationResult[] }): AssessmentComparison`
  - `src/lib/posture/educational-copy.ts`: `NON_DIAGNOSTIC_DISCLAIMER`, `EducationalCopyEntry` (`{ effects: string[]; causes: string[] }`), `getEducationalCopy(id: DeviationId, direction: string): EducationalCopyEntry`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/posture/__tests__/analyze.test.ts
import { describe, it, expect } from 'vitest';
import { analyzePosture, estimateCameraRoll } from '../analyze';
import { DEVIATION_WEIGHTS } from '../thresholds';
import { getEducationalCopy, NON_DIAGNOSTIC_DISCLAIMER } from '../educational-copy';
import { makeSyntheticQuad, rotateView2D } from './fixtures';

describe('analyzePosture & scoring', () => {
  it('weights sum to 100 and neutral skeleton scores 100.0% with 0 deviations', () => {
    const sum = Object.values(DEVIATION_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
    const res = analyzePosture(makeSyntheticQuad());
    expect(res.score).toBe(100.0);
    expect(res.deviationsCount).toBe(0);
    expect(res.deviations).toHaveLength(10);
  });

  // Review Focus #1: Portrait 9:16 aspect invariance
  it('computes identical angles for 1080x1920 portrait vs 1000x1000 square geometry', () => {
    const square = analyzePosture(makeSyntheticQuad({ width: 1000, height: 1000, forwardHeadDeg: 14, kneeVarusDeg: 5 }));
    const portrait = analyzePosture(makeSyntheticQuad({ width: 1080, height: 1920, forwardHeadDeg: 14, kneeVarusDeg: 5 }));
    const fhSq = square.deviations.find((d) => d.id === 'forward_head')!;
    const fhPt = portrait.deviations.find((d) => d.id === 'forward_head')!;
    const knSq = square.deviations.find((d) => d.id === 'knee_alignment')!;
    const knPt = portrait.deviations.find((d) => d.id === 'knee_alignment')!;
    expect(fhPt.metricDeg).toBeCloseTo(fhSq.metricDeg, 1);
    expect(knPt.metricDeg).toBeCloseTo(knSq.metricDeg, 1);
  });

  it('cancels +3° fixed-tripod camera roll across shoulders, hips, thoracic lean, and head tilt', () => {
    const quad = makeSyntheticQuad();
    quad.front = rotateView2D(quad.front, 3);
    quad.back = rotateView2D(quad.back, 3);
    const roll = estimateCameraRoll(quad.front, quad.back);
    expect(roll.estimatedRollDeg).toBeCloseTo(3.0, 1);
    const res = analyzePosture(quad, { applyRollComp: true });
    for (const id of ['shoulder_imbalance', 'hip_imbalance', 'thoracic_misalignment', 'head_tilt'] as const) {
      expect(Math.abs(res.deviations.find((d) => d.id === id)!.metricDeg)).toBeLessThan(0.3);
    }
    expect(res.globalWarnings.some((w) => w.includes('auto-compensated'))).toBe(true);
  });

  it('detects all 10 deviations with correct sign, dynamic knee title, overlays, and calibrated score', () => {
    const quad = makeSyntheticQuad({
      upperRotDeg: 9, lowerRotDeg: 11, thoracicLeanDeg: 2.5, headTiltDeg: 3.5,
      roundedShDeg: 7.5, forwardHeadDeg: 14, shoulderImbDeg: 2.5, hipImbDeg: 2.5,
      kneeVarusDeg: 5.5, swaybackDeg: 7.5,
    });
    const res = analyzePosture(quad);
    expect(res.deviationsCount).toBe(10);
    expect(res.score).toBeGreaterThan(68);
    expect(res.score).toBeLessThan(82);
    expect(res.deviations.find((d) => d.id === 'knee_alignment')!.title).toBe('Varus knees');
    for (const d of res.deviations) {
      expect(d.overlays.length).toBeGreaterThan(0);
      expect(getEducationalCopy(d.id, d.direction).effects.length).toBeGreaterThan(0);
    }
    expect(NON_DIAGNOSTIC_DISCLAIMER).toBe('This report describes what the camera measured. It is not a medical diagnosis.');
  });

  // Review Focus #3: Manual override bypasses 3D worldLandmarks & resets cleanly
  it('disables 3D blending on manual edit for 1:1 monotonic drag and restores exact score on reset', () => {
    const quad = makeSyntheticQuad({ upperRotWorldDeg: 15, upperRot2DDeg: 0 });
    const autoRes = analyzePosture(quad);
    const edited = structuredClone(quad);
    edited.left_side.manualOverrides = { 11: { x: edited.left_side.autoLandmarks[11].x - 0.04, y: edited.left_side.autoLandmarks[11].y } };
    const editRes = analyzePosture(edited);
    const devEdit = editRes.deviations.find((d) => d.id === 'upper_body_rotation')!;
    expect(devEdit.usedManualOverrides).toBe(true);
    expect(devEdit.metricDeg).toBeGreaterThan(3);
    edited.left_side.manualOverrides = {};
    expect(analyzePosture(edited).score).toBe(autoRes.score);
  });

  // Review Focus #4: Zero-length degenerate segments never produce NaN/Infinity
  it('guards degenerate overlapping landmarks against NaN or Infinity', () => {
    const quad = makeSyntheticQuad();
    for (const v of Object.values(quad)) {
      v.autoLandmarks = v.autoLandmarks.map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
      v.worldLandmarks = v.worldLandmarks.map(() => ({ x: 0, y: 0, z: 0, visibility: 1 }));
    }
    const res = analyzePosture(quad);
    expect(Number.isFinite(res.score)).toBe(true);
    for (const d of res.deviations) {
      expect(Number.isFinite(d.metricDeg)).toBe(true);
      expect(Number.isFinite(d.deduction)).toBe(true);
    }
  });
});

// src/lib/posture/__tests__/compare.test.ts
import { describe, it, expect } from 'vitest';
import { analyzePosture } from '../analyze';
import { compareAssessments } from '../compare';
import { makeSyntheticQuad } from './fixtures';

describe('compareAssessments', () => {
  it('computes scoreDelta, deviationsCountDelta, and improved/unchanged/worsened with ±0.5° deadband', () => {
    const a = analyzePosture(makeSyntheticQuad({ forwardHeadDeg: 16, headTiltDeg: 3.0, shoulderImbDeg: 2.0 }));
    const b = analyzePosture(makeSyntheticQuad({ forwardHeadDeg: 10, headTiltDeg: 3.2, shoulderImbDeg: 4.0 }));
    const diff = compareAssessments(
      { overallScore: a.score, deviationsCount: a.deviationsCount, deviations: a.deviations },
      { overallScore: b.score, deviationsCount: b.deviationsCount, deviations: b.deviations },
    );
    expect(diff.scoreDelta).toBeCloseTo(b.score - a.score, 1);
    expect(diff.deviations.find((d) => d.id === 'forward_head')!.status).toBe('improved');
    expect(diff.deviations.find((d) => d.id === 'head_tilt')!.status).toBe('unchanged');
    expect(diff.deviations.find((d) => d.id === 'shoulder_imbalance')!.status).toBe('worsened');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/posture/__tests__/analyze.test.ts src/lib/posture/__tests__/compare.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement thresholds, overlays, analyze, compare, and static educational copy**

- `src/lib/posture/thresholds.ts`: exact weights (`forward_head: 12`, `swayback_posture: 12`, `thoracic_misalignment: 11`, `upper_body_rotation: 10`, `lower_body_rotation: 10`, `rounded_shoulders: 10`, `hip_imbalance: 10`, `shoulder_imbalance: 9`, `knee_alignment: 9`, `head_tilt: 7`), exact `(t0, t1, t2)` thresholds per Spec §6.4 (including `posterior_pelvic_shift` opposite thresholds `(5.0, 9.0, 14.0)`), half-open $C^0$ piecewise-linear `severityIntensity` & `classifySeverity` (`m < t0` normal, `t0 <= m < t1` mild, `t1 <= m < t2` moderate, `m >= t2` severe, capped at `1.0` for `m >= tCap`), `computeOverallScore` (`100 * (1 - sumDeductions / sumWeights)` rounded to 1 decimal, `100.0` if `sumWeights === 0`), and color bands (`>=85` green, `65–84.9` amber, `<65` red).
- `src/lib/posture/overlays.ts`: exact `OVERLAY_STYLE` (`#1F2937`/`#FFFFFF` dashed, `#EF4444` 2.5px segments, `#FACC15` fill / `#CA8A04` 1.5px stroke dots) and `buildDeviationOverlays` matching Spec §6.4 column 7.
- `src/lib/posture/analyze.ts`: implement `estimateCameraRoll` using the consistent front-bias sign (`R_sh = (s_front - s_back)/2`, `R_hip = (h_front - h_back)/2`, `R_lean = (lean_f - lean_b)/2`, `headTilt = rawHeadTilt - R_est` when consistent within `1.2°` and `|R_est| >= 1.0°`), all 10 exact formulas from Spec §6.4 (using `atan2Deg` and explicit world-meter `|w[a].x - w[b].x|` denominators for 3D #1/#2; `leadL * leadR < 0 && max(|leadL|, |leadR|) > 0.035` for `stance_inconsistency` and `lead = 0` + warning if both far ankles have `vis < 0.45`; flipped-x `back`-view knee check and max-magnitude `metricDeg` for unilateral/asymmetric #9; dynamic title `"Posterior pelvic shift"` with `(5.0, 9.0, 14.0)` thresholds for #10; force `severity = 'normal', detected = false, deduction = 0` whenever `direction === 'neutral'`), 2D+3D blending disabled when `usedManualOverrides === true`, and warnings (`stance_inconsistency`, `2D/3D disagreement`, `arm asymmetry`, `front/back knee disagreement`).
- `src/lib/posture/compare.ts`: deterministic `compareAssessments` with `±0.5°` deadband.
- `src/lib/posture/educational-copy.ts`: static curated `effects` / `causes` arrays for all 10 deviations (plus distinct `valgus`, `retracted`, `posterior_pelvic_shift` entries) and verbatim `NON_DIAGNOSTIC_DISCLAIMER`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/posture/__tests__/analyze.test.ts src/lib/posture/__tests__/compare.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/posture/
git commit -m "feat(posture): implement 10-deviation biomechanics engine, roll compensation, scoring, comparison, and static copy"
```

---

### Task 4: Client Image Preprocessing, Face-Blur Canvas Baker & MediaPipe Pose Detector

**Files:**
- Create: `src/lib/cv/image-preprocess.ts`, `src/lib/cv/pose-detector.ts`
- Test: `src/lib/cv/__tests__/image-preprocess.test.ts`, `src/lib/cv/__tests__/pose-detector.test.ts`

**Interfaces:**
- Consumes: Task 2 (`BlurBox`, `NormalizedPoint`, `WorldPoint`)
- Produces:
  - `src/lib/cv/image-preprocess.ts`: `ProcessedImageCanvas` (`{ canvas, width, height }`), `normalizeImageToCanvas(file: Blob, opts?: { flippedHorizontal?: boolean; maxEdge?: number }): Promise<ProcessedImageCanvas>`, `renderBlurredJpeg(source: HTMLCanvasElement, blurBox: BlurBox | null, opts?: { quality?: number; forcePixelate?: boolean }): Promise<Blob>`
  - `src/lib/cv/pose-detector.ts`: `PoseDetectionOutput` (`{ poseCount: number; landmarks: NormalizedPoint[]; worldLandmarks: WorldPoint[]; delegateUsed: 'GPU' | 'CPU'; modelVariantUsed: 'heavy' | 'full' | 'custom' }`), `detectPoseOnCanvas(canvas: HTMLCanvasElement, opts?: { modelUrl?: string }): Promise<PoseDetectionOutput>`, `resetPoseLandmarkerForTests(): void`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/cv/__tests__/image-preprocess.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { normalizeImageToCanvas, renderBlurredJpeg } from '../image-preprocess';

describe('image-preprocess', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  // Review Focus #1: EXIF orientation applied before measuring width/height & resizing <= 1200px
  it('calls createImageBitmap with imageOrientation: from-image, caps long edge at 1200, and flips horizontally when requested', async () => {
    const drawImage = vi.fn();
    const scale = vi.fn();
    const translate = vi.fn();
    const createBitmap = vi.fn().mockResolvedValue({ width: 1800, height: 2400, close: vi.fn() });
    vi.stubGlobal('createImageBitmap', createBitmap);
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, scale, translate }) }),
    });

    const res = await normalizeImageToCanvas(new Blob(['x']), { flippedHorizontal: true });
    expect(createBitmap).toHaveBeenCalledWith(expect.any(Blob), { imageOrientation: 'from-image' });
    expect(res.width).toBe(900);
    expect(res.height).toBe(1200);
    expect(scale).toHaveBeenCalledWith(-1, 1);
  });

  it('uses downscale-upscale pixelation fallback when ctx.filter is unsupported or forcePixelate is true', async () => {
    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), imageSmoothingEnabled: true }), toBlob }),
    });
    const src = { width: 600, height: 800 } as unknown as HTMLCanvasElement;
    const blob = await renderBlurredJpeg(src, { x: 0.4, y: 0.1, w: 0.2, h: 0.15 }, { forcePixelate: true, quality: 0.85 });
    expect(blob.type).toBe('image/jpeg');
    expect(drawImage.mock.calls.length).toBeGreaterThanOrEqual(3); // base + downscale + upscale
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });
});

// src/lib/cv/__tests__/pose-detector.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { detectPoseOnCanvas, resetPoseLandmarkerForTests } from '../pose-detector';

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn().mockResolvedValue('wasm-fileset') },
  PoseLandmarker: { createFromOptions: vi.fn() },
}));

describe('pose-detector', () => {
  beforeEach(() => { resetPoseLandmarkerForTests(); vi.clearAllMocks(); });

  it('falls back from GPU delegate to CPU delegate automatically and uses runningMode: IMAGE', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }))],
      worldLandmarks: [Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9 }))],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('WebGL unavailable'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.delegateUsed).toBe('CPU');
    expect(out.modelVariantUsed).toBe('heavy');
    expect(out.poseCount).toBe(1);
    expect(out.landmarks).toHaveLength(33);
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledWith(
      'wasm-fileset',
      expect.objectContaining({ runningMode: 'IMAGE', numPoses: 2 }),
    );
  });

  it('falls back from pose_landmarker_heavy.task to pose_landmarker_full.task (never lite) if heavy fails on both delegates', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }))],
      worldLandmarks: [Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9 }))],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('heavy GPU fail'))
      .mockRejectedValueOnce(new Error('heavy CPU fail'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.modelVariantUsed).toBe('full');
    expect(out.delegateUsed).toBe('GPU');
    const thirdCall = vi.mocked(PoseLandmarker.createFromOptions).mock.calls[2][1] as { baseOptions: { modelAssetPath: string } };
    expect(thirdCall.baseOptions.modelAssetPath).toContain('pose_landmarker_full.task');
    expect(thirdCall.baseOptions.modelAssetPath).not.toContain('lite');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/cv/__tests__/image-preprocess.test.ts src/lib/cv/__tests__/pose-detector.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `image-preprocess.ts` and `pose-detector.ts`**

- `src/lib/cv/image-preprocess.ts`: decode via `createImageBitmap(file, { imageOrientation: 'from-image' })`, scale preserving aspect ratio so `max(w, h) <= maxEdge` (default `1200`), apply `translate(width, 0); scale(-1, 1)` when `flippedHorizontal` is true, and close bitmap in `finally`. In `renderBlurredJpeg`, copy `source` to output canvas, apply blurred region if `blurBox !== null` (using downscale-upscale pixelation when `forcePixelate` or `'filter' in ctx === false`), and export `image/jpeg` at `quality` (default `0.85`).
- `src/lib/cv/pose-detector.ts`: lazy singleton calling `FilesetResolver.forVisionTasks('/mediapipe/wasm')` and `PoseLandmarker.createFromOptions` with `runningMode: 'IMAGE'`, `numPoses: 2` (so multi-person photos are detected and blocked!). Resolution order: if `opts?.modelUrl` or `process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL` is set, try `[custom: GPU → CPU]`; otherwise try `heavy` (`https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`, `GPU` → `CPU`), and if both fail, fall back to `full` (`https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`, `GPU` → `CPU`; never `lite`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/cv/__tests__/image-preprocess.test.ts src/lib/cv/__tests__/pose-detector.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cv/
git commit -m "feat(cv): add EXIF-aware canvas preprocessing, face-blur baker, and MediaPipe PoseLandmarker loader"
```

---

### Task 5: Database Schema (Drizzle + Neon/PGlite) & Better Auth Setup

**Files:**
- Create: `src/db/schema/auth.ts`, `src/db/schema/posture.ts`, `src/db/schema/index.ts`, `src/db/index.ts`, `drizzle.config.ts`, `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/lib/session.ts`, `src/proxy.ts`, `src/app/api/auth/[...all]/route.ts`
- Test: `src/db/__tests__/schema-and-auth.test.ts`

**Interfaces:**
- Consumes: Task 2 (`ViewType`, `DeviationId`, `Severity`, `NormalizedPoint`, `WorldPoint`, `ManualOverride`, `BlurBox`, `OverlayPrimitive`)
- Produces:
  - `src/db/schema/index.ts`: `user`, `session`, `account`, `verification`, `assessments`, `assessmentViews`, `assessmentDeviations`
  - `src/db/index.ts`: `AppDatabase`, `getDb(): AppDatabase`, `createTestDb(): Promise<{ db: AppDatabase; close: () => Promise<void> }>`
  - `src/lib/auth.ts`: `createAuth(dbInstance?: AppDatabase, opts?: { useNextCookies?: boolean })`, `getAuth(): ReturnType<typeof createAuth>`, `getEnabledOAuthProviders(): { google: boolean; github: boolean }`
  - `src/lib/auth-client.ts`: `authClient`
  - `src/lib/session.ts`: `SessionUser` (`{ id: string; email: string; name: string }`), `UnauthorizedError`, `getServerSession(hdrs?: Headers): Promise<SessionUser | null>`, `requireSession(request?: Request): Promise<SessionUser>`

- [ ] **Step 1: Write the failing test**

```ts
// src/db/__tests__/schema-and-auth.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../index';
import { assessments, assessmentViews, user } from '../schema';
import { createAuth, getEnabledOAuthProviders } from '../../lib/auth';

describe('Drizzle schema (PGlite) & Better Auth', () => {
  let closeDb: (() => Promise<void>) | undefined;
  afterEach(async () => { await closeDb?.(); closeDb = undefined; });

  it('enforces unique (assessmentId, view) and cascades deletes from assessment to views', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    const now = new Date();
    await ctx.db.insert(user).values({ id: 'u1', name: 'Alex', email: 'a@example.com', emailVerified: false, createdAt: now, updatedAt: now });
    const [a] = await ctx.db.insert(assessments).values({ userId: 'u1', overallScore: 80.5, deviationsCount: 2 }).returning();
    await ctx.db.insert(assessmentViews).values({
      assessmentId: a.id, view: 'front', blobPathname: 'users/u1/front.jpg',
      blobByteSize: 1000, imageWidth: 900, imageHeight: 1200, autoLandmarks: [], worldLandmarks: [],
    });
    await expect(ctx.db.insert(assessmentViews).values({
      assessmentId: a.id, view: 'front', blobPathname: 'users/u1/front2.jpg',
      blobByteSize: 1000, imageWidth: 900, imageHeight: 1200, autoLandmarks: [], worldLandmarks: [],
    })).rejects.toThrow();
    await ctx.db.delete(assessments).where(eq(assessments.id, a.id));
    expect(await ctx.db.select().from(assessmentViews)).toHaveLength(0);
  });

  it('signs up and signs in with email/password via Better Auth without DATABASE_URL and reads optional OAuth env flags', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    const auth = createAuth(ctx.db);
    const res = await auth.api.signUpEmail({ body: { name: 'Alex', email: 'alex@example.com', password: 'Password123!' } });
    expect(res.user.email).toBe('alex@example.com');
    expect(getEnabledOAuthProviders()).toEqual({ google: false, github: false });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/db/__tests__/schema-and-auth.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement Drizzle schema, multi-driver DB factory, lazy Better Auth, and Next 16 `proxy.ts`**

- `src/db/schema/auth.ts` & `src/db/schema/posture.ts`: define exact tables, foreign keys (`ON DELETE CASCADE`), indexes, and unique constraints from Spec §5.1.
- `src/db/index.ts`: lazy `getDb()` singleton (never connects at module import time) selecting driver at runtime: Neon URL (`neon.tech` or `DB_DRIVER=neon`) → `drizzle-orm/neon-serverless` + `@neondatabase/serverless` `Pool`; `DB_DRIVER=pglite` or `DATABASE_URL` starting with `pglite://` → `drizzle-orm/pglite` + `@electric-sql/pglite`; else TCP `drizzle-orm/node-postgres` + `pg`. `createTestDb()` creates an in-memory `new PGlite()`, wraps it with `drizzle(client, { schema })`, and applies schema DDL via `pushSchema` from `drizzle-kit/api` (`const { apply } = await pushSchema(schema, db as never); await apply();`).
- `drizzle.config.ts`: point `schema: './src/db/schema/index.ts'`, `out: './drizzle'`, `dialect: 'postgresql'`, `dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL! }`.
- `src/lib/auth.ts`: export `createAuth(dbInstance?, opts?)` calling `betterAuth({ secret: process.env.BETTER_AUTH_SECRET ?? (dbInstance ? 'test-secret-at-least-32-chars-long-0000' : undefined), database: drizzleAdapter(dbInstance ?? getDb(), { provider: 'pg', schema, transaction: true }), emailAndPassword: { enabled: true }, socialProviders: conditionalGoogleAndGitHub, plugins: (opts?.useNextCookies ?? !dbInstance) ? [nextCookies()] : [] })` (`nextCookies()` MUST be last when enabled). Export lazy `getAuth()` singleton — **do NOT instantiate `auth` eagerly at top level** (prevents `next build` and Vitest from calling `getDb()` when `DATABASE_URL` is unset).
- `src/lib/auth-client.ts`: `createAuthClient()` from `better-auth/react`.
- `src/app/api/auth/[...all]/route.ts`: lazily delegate `GET` and `POST` through `toNextJsHandler(getAuth())` inside handler functions.
- `src/proxy.ts`: Next.js 16 proxy checking Better Auth session cookie via `getSessionCookie(request)` to redirect unauthenticated browser requests for `/`, `/assessments/*`, `/compare` to `/login` (UX convenience only; never sole auth).
- `src/lib/session.ts`: export `UnauthorizedError`, `getServerSession` calling `getAuth().api.getSession({ headers })`, and `requireSession` throwing `UnauthorizedError` (status 401) when absent.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/db/__tests__/schema-and-auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/db/ drizzle.config.ts src/lib/auth.ts src/lib/auth-client.ts src/lib/session.ts src/proxy.ts src/app/api/auth/
git commit -m "feat(db,auth): add Drizzle schema, Neon/PGlite factory, Better Auth 1.7, and Next 16 proxy"
```

---

### Task 6: Private Blob Storage Abstraction (`VercelBlobStorage` + `LocalFsBlobStorage`) & Upload Routes

**Files:**
- Create: `src/lib/storage/blob-storage.ts`, `src/lib/storage/vercel-blob.ts`, `src/lib/storage/local-fs-blob.ts`, `src/lib/storage/client-upload.ts`, `src/app/api/uploads/presign/route.ts`, `src/app/api/uploads/local/route.ts`
- Test: `src/lib/storage/__tests__/blob-storage.test.ts`

**Interfaces:**
- Consumes: Task 5 (`requireSession`, `UnauthorizedError`)
- Produces:
  - `src/lib/storage/blob-storage.ts`: `BlobStreamResult`, `BlobStorage`, `validateUserBlobPathname(userId: string, pathname: string): boolean`, `getBlobStorage(): BlobStorage`
  - `src/lib/storage/local-fs-blob.ts`: `LocalFsBlobStorage` (constructor `(rootDir?: string)`, `putLocal(pathname: string, bytes: Uint8Array): Promise<void>`)
  - `src/lib/storage/vercel-blob.ts`: `VercelBlobStorage`
  - `src/lib/storage/client-upload.ts`: `UploadedPhotoResult` (`{ pathname: string; byteSize: number }`), `uploadPhotoBlob(blob: Blob, pathname: string): Promise<UploadedPhotoResult>`
  - Routes: `GET/POST /api/uploads/presign`, `PUT /api/uploads/local`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/storage/__tests__/blob-storage.test.ts
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateUserBlobPathname } from '../blob-storage';
import { LocalFsBlobStorage } from '../local-fs-blob';
import { VercelBlobStorage } from '../vercel-blob';

vi.mock('@vercel/blob', () => ({
  issueSignedToken: vi.fn().mockResolvedValue({
    delegationToken: 'del-tok', clientSigningToken: 'sec-tok', validUntil: Date.now() + 3600_000,
  }),
  presignUrl: vi.fn().mockResolvedValue({ presignedUrl: 'https://s.private.blob.vercel-storage.com/users/u1/a.jpg?sig=1' }),
  get: vi.fn(),
  del: vi.fn().mockResolvedValue(undefined),
}));

describe('BlobStorage abstraction', () => {
  it('validates user-scoped JPEG pathnames and rejects cross-user or traversal paths', () => {
    expect(validateUserBlobPathname('u1', 'users/u1/drafts/d1/front-abc.jpg')).toBe(true);
    expect(validateUserBlobPathname('u1', 'users/u2/drafts/d1/front.jpg')).toBe(false);
    expect(validateUserBlobPathname('u1', 'users/u1/../../etc/passwd.jpg')).toBe(false);
    expect(validateUserBlobPathname('u1', 'users/u1/photo.png')).toBe(false);
  });

  it('LocalFsBlobStorage writes, streams with ETag/304, and deletes idempotently', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-blobs-'));
    const store = new LocalFsBlobStorage(dir);
    await store.putLocal('users/u1/test.jpg', new Uint8Array([0xff, 0xd8, 0xff]));
    const first = await store.getStream('users/u1/test.jpg');
    expect(first?.status).toBe(200);
    expect(first?.etag).toBeTruthy();
    const cached = await store.getStream('users/u1/test.jpg', first!.etag!);
    expect(cached?.status).toBe(304);
    await store.deleteMany(['users/u1/test.jpg', 'users/u1/already-gone.jpg']);
    expect(await store.getStream('users/u1/test.jpg')).toBeNull();
  });

  it('VercelBlobStorage caches issueSignedToken across multiple presignUrl calls', async () => {
    const { issueSignedToken, presignUrl } = await import('@vercel/blob');
    const store = new VercelBlobStorage();
    const url1 = await store.getSignedReadUrl('users/u1/front.jpg', 600);
    const url2 = await store.getSignedReadUrl('users/u1/back.jpg', 600);
    expect(url1).toContain('private.blob.vercel-storage.com');
    expect(url2).toContain('private.blob.vercel-storage.com');
    expect(issueSignedToken).toHaveBeenCalledTimes(1);
    expect(presignUrl).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/storage/__tests__/blob-storage.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `BlobStorage`, both adapters, upload routes, and client uploader**

- `src/lib/storage/blob-storage.ts`: define `BlobStorage` interface (Spec §5.2), `validateUserBlobPathname(userId, pathname)` (`^users/${escapedUserId}/[a-zA-Z0-9/_-]+\.jpg$` + reject `..`), and `getBlobStorage()` choosing `LocalFsBlobStorage` when `STORAGE_DRIVER === 'local'` or neither `BLOB_STORE_ID` nor `BLOB_READ_WRITE_TOKEN` is set.
- `src/lib/storage/local-fs-blob.ts`: store files under resolved `rootDir` (verifying `resolved.startsWith(rootDir + path.sep)`), compute weak SHA-256 ETag, return `304` on matching `ifNoneMatch`, ignore `ENOENT` in `deleteMany`, return `/api/assessments/...` placeholder or relative path from `getSignedReadUrl` (caller replaces with `/api/assessments/${id}/photos/${view}` when `driver === 'local'`).
- `src/lib/storage/vercel-blob.ts`: cache one `issueSignedToken({ pathname: '*', operations: ['get'], validUntil: now + 55 * 60_000 })` until 5 min before expiry; call `presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil: now + ttlSeconds * 1000 })`; `getStream` calls `get(pathname, { access: 'private', ifNoneMatch })`; `deleteMany` calls `del(pathnames)` ignoring `BlobNotFoundError`.
- `src/app/api/uploads/presign/route.ts`: `GET` (after `requireSession`) returns `200 { driver: getBlobStorage().driver }`. `POST` returns `404` in `local` mode; in `vercel` mode calls `handleUploadPresigned` (requiring session inside `getSignedToken`, validating `validateUserBlobPathname(user.id, pathname)`, issuing `operations: ['put']`, `allowedContentTypes: ['image/jpeg']`, `maximumSizeInBytes: 2 * 1024 * 1024`, `addRandomSuffix: true`, using `BLOB_WEBHOOK_PUBLIC_KEY`).
- `src/app/api/uploads/local/route.ts`: return `404` when `getBlobStorage().driver !== 'local'`; authenticate user, validate `pathname`, enforce `Content-Type: image/jpeg` and `<= 2 MB`, write via `LocalFsBlobStorage.putLocal()`.
- `src/lib/storage/client-upload.ts`: fetch `GET /api/uploads/presign` once per page session (cached) to learn `driver`; if `'local'`, `PUT` directly to `/api/uploads/local?pathname=${encodeURIComponent(pathname)}` returning `{ pathname, byteSize }`; if `'vercel'`, call `const res = await uploadPresigned(pathname, blob, { access: 'private', handleUploadUrl: '/api/uploads/presign', contentType: 'image/jpeg' })` from `@vercel/blob/client` and return `{ pathname: res.pathname, byteSize: blob.size }` (preserving Vercel's `addRandomSuffix: true` final pathname).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/storage/__tests__/blob-storage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/ src/app/api/uploads/
git commit -m "feat(storage): add private BlobStorage abstraction with Vercel Blob signed URLs and local FS adapter"
```

---

### Task 7: Assessment REST API Routes (CRUD, Recompute on PATCH, Photo Proxy, Compare)

**Files:**
- Create: `src/lib/api/assessment-schemas.ts`, `src/lib/api/assessments-service.ts`, `src/app/api/assessments/route.ts`, `src/app/api/assessments/[id]/route.ts`, `src/app/api/assessments/[id]/photos/[view]/route.ts`, `src/app/api/assessments/compare/route.ts`
- Test: `src/lib/api/__tests__/assessments-api.test.ts`

**Interfaces:**
- Consumes: Task 2 (`types.ts`), Task 3 (`analyzePosture`, `compareAssessments`), Task 5 (`AppDatabase`, `getDb`, `schema`, `requireSession`, `UnauthorizedError`), Task 6 (`BlobStorage`, `validateUserBlobPathname`, `getBlobStorage`)
- Produces:
  - `src/lib/api/assessment-schemas.ts`: `createAssessmentSchema`, `patchAssessmentSchema`, `listAssessmentsQuerySchema`, `TrendPoint` (`{ id: string; takenAt: string; label: string | null; overallScore: number; deviationsCount: number }`), `AssessmentSummary` (`TrendPoint & { notes: string | null; frontThumbnailUrl: string }`), `AssessmentViewDto` (`ViewPoseRecord & { blobPathname: string; blobByteSize: number; photoUrl: string; photoProxyUrl: string; validationWarnings: string[] }`), `AssessmentDetail` (`{ id: string; label: string | null; notes: string | null; takenAt: string; overallScore: number; deviationsCount: number; estimatedCameraRollDeg: number | null; globalWarnings: string[]; faceBlurApplied: boolean; views: Record<ViewType, AssessmentViewDto>; deviations: DeviationResult[] }`)
  - `src/lib/api/assessments-service.ts`: `ForbiddenError`, `createAssessmentsService(db: AppDatabase, storage: BlobStorage)` returning `{ createAssessment, listAssessments, getAssessmentById, patchAssessment, deleteAssessment, getPhotoStream, compareUserAssessments }`
  - HTTP Routes: `GET/POST /api/assessments`, `GET/PATCH/DELETE /api/assessments/[id]`, `GET /api/assessments/[id]/photos/[view]`, `GET /api/assessments/compare`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/api/__tests__/assessments-api.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb } from '../../../db';
import { user } from '../../../db/schema';
import { LocalFsBlobStorage } from '../../storage/local-fs-blob';
import { createAssessmentsService } from '../assessments-service';
import { makeSyntheticQuad } from '../../posture/__tests__/fixtures';

describe('assessments-service integration (PGlite + LocalFsBlobStorage)', () => {
  let closeDb: (() => Promise<void>) | undefined;
  afterEach(async () => { await closeDb?.(); closeDb = undefined; });

  it('creates (authoritative server score), lists with trend, patches & resets manualOverrides without re-upload, streams photo with 304, compares, and deletes blobs idempotently', async () => {
    const { db, close } = await createTestDb();
    closeDb = close;
    const storage = new LocalFsBlobStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'api-blobs-')));
    const svc = createAssessmentsService(db, storage);
    const now = new Date();
    await db.insert(user).values([
      { id: 'u1', name: 'A', email: 'a@test.com', emailVerified: false, createdAt: now, updatedAt: now },
      { id: 'u2', name: 'B', email: 'b@test.com', emailVerified: false, createdAt: now, updatedAt: now },
    ]);

    const buildPayload = async (uid: string, draft: string, forwardHeadDeg = 0) => {
      const quad = makeSyntheticQuad({ forwardHeadDeg });
      const views = {} as Record<string, unknown>;
      for (const v of ['front', 'left_side', 'right_side', 'back'] as const) {
        const p = `users/${uid}/drafts/${draft}/${v}.jpg`;
        await storage.putLocal(p, new Uint8Array([0xff, 0xd8, 0xff]));
        views[v] = { ...quad[v], blobPathname: p, blobByteSize: 3, validationWarnings: [] };
      }
      return { label: draft, faceBlurApplied: true, views };
    };

    const a1 = await svc.createAssessment('u1', await buildPayload('u1', 'd1', 16) as never);
    expect(a1.overallScore).toBeLessThan(100);
    expect(a1.deviations).toHaveLength(10);
    expect(typeof a1.takenAt).toBe('string');

    // Review Focus #2: Cross-user isolation & blobPathname prefix injection
    await expect(svc.getAssessmentById('u2', a1.id)).resolves.toBeNull();
    const badPayload = await buildPayload('u1', 'd-bad', 0);
    (badPayload.views as Record<string, { blobPathname: string }>).front.blobPathname = 'users/u2/stolen.jpg';
    await expect(svc.createAssessment('u1', badPayload as never)).rejects.toThrow(/forbidden|invalid blob/i);

    // PATCH manual overrides recomputes score without touching blobPathname, and {} resets cleanly
    const patched = await svc.patchAssessment('u1', a1.id, {
      label: 'Baseline Edited',
      manualOverridesByView: { left_side: { 7: { x: a1.views.left_side.autoLandmarks[11].x, y: a1.views.left_side.autoLandmarks[7].y } } },
    });
    expect(patched?.label).toBe('Baseline Edited');
    expect(patched?.views.left_side.blobPathname).toBe(a1.views.left_side.blobPathname);
    expect(patched?.overallScore).not.toBe(a1.overallScore);
    const reset = await svc.patchAssessment('u1', a1.id, { manualOverridesByView: { left_side: {} } });
    expect(reset?.views.left_side.manualOverrides).toEqual({});
    expect(reset?.overallScore).toBe(a1.overallScore);

    // Same-origin photo stream + 304 ETag
    const stream1 = await svc.getPhotoStream('u1', a1.id, 'front');
    expect(stream1?.status).toBe(200);
    const stream304 = await svc.getPhotoStream('u1', a1.id, 'front', stream1!.etag!);
    expect(stream304?.status).toBe(304);

    // Compare two assessments
    const a2 = await svc.createAssessment('u1', await buildPayload('u1', 'd2', 4) as never);
    const cmp = await svc.compareUserAssessments('u1', a1.id, a2.id);
    expect(cmp?.comparison.scoreDelta).toBeGreaterThan(0);

    // Review Focus #2: Delete removes DB rows & blobs idempotently even if one blob already vanished
    await storage.deleteMany([a1.views.front.blobPathname]);
    await expect(svc.deleteAssessment('u1', a1.id)).resolves.toBe(true);
    expect(await svc.getAssessmentById('u1', a1.id)).toBeNull();
    expect(await storage.getStream(a1.views.back.blobPathname)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/api/__tests__/assessments-api.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement Zod schemas, transactional service, and Next.js Route Handlers**

- `src/lib/api/assessment-schemas.ts`: Zod validation for 4 views (each 33 `autoLandmarks`, 33 `worldLandmarks`, optional `manualOverrides`, `imageWidth`/`imageHeight` > 0), `label` max 120, `notes` max 2000, `sort` enum, plus UUID (`z.string().uuid()`) and `ViewType` route-param validators.
- `src/lib/api/assessments-service.ts`: export `ForbiddenError` and `createAssessmentsService(db, storage)`:
  - Serialize `takenAt` as ISO-8601 string (`row.takenAt.toISOString()`) in every returned DTO so RSC props and HTTP JSON payloads match identically, and map DB `assessment_deviations.deviationId` → DTO `DeviationResult.id` ordered by `orderIndex ASC`.
  - `createAssessment`: validate all 4 `blobPathname`s with `validateUserBlobPathname(userId, p)` (throw `ForbiddenError` on failure), run `analyzePosture()` authoritatively on the server, insert `assessments` + 4 `assessmentViews` + 10 `assessmentDeviations` inside `db.transaction()`.
  - `listAssessments`: return filtered/sorted page (`items` with front thumbnail signed URL or `/api/assessments/${id}/photos/front` in local mode) plus full lightweight `trend` array ordered by `takenAt ASC`.
  - `getAssessmentById`: check `userId`, attach `photoUrl` (direct signed Blob URL in `vercel` mode; proxy URL in `local` mode) and `photoProxyUrl: '/api/assessments/${id}/photos/${view}'` for PDF export.
  - `patchAssessment`: check ownership; for each view key present in `manualOverridesByView`, **replace** that view's `manualOverrides` object wholesale (leaving omitted views untouched, so `{ left_side: {} }` resets cleanly), re-run `analyzePosture()`, update `assessments`, `assessmentViews`, and replace `assessmentDeviations` inside `db.transaction()`.
  - `deleteAssessment`: check ownership, fetch 4 pathnames, delete DB row (CASCADE), call `storage.deleteMany(pathnames)`.
  - `getPhotoStream`: check ownership, look up view's `blobPathname`, delegate to `storage.getStream(pathname, ifNoneMatch)`.
  - `compareUserAssessments`: fetch both `a` and `b` scoped to `userId`, return both details + `compareAssessments(a, b)`.
- Route Handlers (`src/app/api/assessments/**`): wrap `requireSession(request)`, validate UUID (`[id]`, `a`, `b`), `ViewType` (`[view]`), and JSON bodies with Zod (`400` on malformed IDs/views/payloads), map `UnauthorizedError` → `401`, `ForbiddenError` → `403`, missing/other-user → `404`. `POST /api/assessments` returns `201 { id: created.id, assessment: created }`. On `/api/assessments/[id]/photos/[view]`, emit `Cache-Control: private, no-cache`, `ETag`, `X-Content-Type-Options: nosniff` (and `304` empty body on cache hit).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/api/__tests__/assessments-api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/api/ src/app/api/assessments/
git commit -m "feat(api): add assessment CRUD, server-recomputed PATCH, photo proxy, and compare routes"
```

---

### Task 8: Shared Visuals — Ideal Posture SVGs, Annotated Photo Renderer & Interactive Landmark Editor

**Files:**
- Create: `src/lib/visuals/ideal-silhouettes.ts`, `src/components/posture/IdealPostureSvg.tsx`, `src/components/posture/AnnotatedPhoto.tsx`, `src/components/posture/LandmarkEditor.tsx`
- Test: `src/components/posture/__tests__/visuals.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`ViewType`, `DeviationId`, `LandmarkIndex`, `NormalizedPoint`, `ManualOverride`, `OverlayPrimitive`, `DRAGGABLE_LANDMARKS_BY_VIEW`), Task 3 (`OVERLAY_STYLE`)
- Produces:
  - `src/lib/visuals/ideal-silhouettes.ts`: `IdealSilhouetteKind` (`'front' | 'back' | 'side_left' | 'side_right'`), `SvgPrimitive` (`path | line | circle`), `IdealDiagramSpec` (`{ viewBox: '0 0 240 480'; silhouetteKind: IdealSilhouetteKind; body: SvgPrimitive[]; guides: SvgPrimitive[] }`), `mirrorX(x: number): number`, `getIdealDiagramSpec(deviationId: DeviationId, primaryView: ViewType): IdealDiagramSpec`
  - `src/components/posture/IdealPostureSvg.tsx`: `IdealPostureSvg({ deviationId, primaryView, className? })`
  - `src/components/posture/AnnotatedPhoto.tsx`: `AnnotatedPhoto({ src, alt, imageWidth, imageHeight, overlays, showOverlays?, className? })`
  - `src/components/posture/LandmarkEditor.tsx`: `LandmarkEditor({ view, src, imageWidth, imageHeight, autoLandmarks, manualOverrides, overlays?, onChange, onResetView })`

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
// src/components/posture/__tests__/visuals.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { getIdealDiagramSpec, mirrorX } from '../../../lib/visuals/ideal-silhouettes';
import { IdealPostureSvg } from '../IdealPostureSvg';
import { AnnotatedPhoto } from '../AnnotatedPhoto';
import { LandmarkEditor } from '../LandmarkEditor';
import { DRAGGABLE_LANDMARKS_BY_VIEW } from '../../../lib/posture/types';

describe('shared posture visuals & landmark editor', () => {
  it('mirrors side_right coordinates via x\' = 240 - x with zero SVG transform attributes', () => {
    expect(mirrorX(90)).toBe(150);
    const left = getIdealDiagramSpec('forward_head', 'left_side');
    const right = getIdealDiagramSpec('forward_head', 'right_side');
    expect(left.silhouetteKind).toBe('side_left');
    expect(right.silhouetteKind).toBe('side_right');
    const { container } = render(<IdealPostureSvg deviationId="forward_head" primaryView="right_side" />);
    expect(container.querySelector('[transform]')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 240 480');
  });

  it('AnnotatedPhoto renders a plain <img> (never Next Image) plus SVG overlay primitives', () => {
    const { container } = render(
      <AnnotatedPhoto
        src="/api/assessments/1/photos/front"
        alt="Front view"
        imageWidth={900}
        imageHeight={1200}
        overlays={[
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'segment', from: { x: 0.4, y: 0.3 }, to: { x: 0.6, y: 0.3 } },
          { kind: 'dot', x: 0.4, y: 0.3, landmarkIndex: 12 },
        ]}
      />,
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/api/assessments/1/photos/front');
    expect(container.querySelectorAll('circle').length).toBe(1);
    expect(container.querySelectorAll('line').length).toBeGreaterThanOrEqual(2);
  });

  it('LandmarkEditor renders exact draggable subset, clamps keyboard nudges to [0.02, 0.98], and calls onResetView', () => {
    const onChange = vi.fn();
    const onResetView = vi.fn();
    const auto = Array.from({ length: 33 }, () => ({ x: 0.02, y: 0.5, z: 0, visibility: 1 }));
    const { getAllByRole, getByRole } = render(
      <LandmarkEditor view="left_side" src="/test.jpg" imageWidth={900} imageHeight={1200} autoLandmarks={auto} manualOverrides={{}} onChange={onChange} onResetView={onResetView} />,
    );
    const handles = getAllByRole('slider');
    expect(handles).toHaveLength(DRAGGABLE_LANDMARKS_BY_VIEW.left_side.length);
    fireEvent.keyDown(handles[0], { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ 7: { x: 0.02, y: 0.5 } }));
    fireEvent.click(getByRole('button', { name: /reset/i }));
    expect(onResetView).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/posture/__tests__/visuals.test.tsx`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement shared ideal silhouette data, `IdealPostureSvg`, `AnnotatedPhoto`, and `LandmarkEditor`**

- `src/lib/visuals/ideal-silhouettes.ts`: define pure primitive arrays (`path`, `line`, `circle` only; NO `transform`) for `front`, `back`, `side_left`, and programmatically mirrored `side_right` (`mirrorX(x) = 240 - x`) matching Spec §6.6, plus green `#10B981` ideal plumb/level guides and joint rings for every `DeviationId`.
- `src/components/posture/IdealPostureSvg.tsx`: render `getIdealDiagramSpec` inside `<svg viewBox="0 0 240 480">` over a `#F8FAFC` rounded card.
- `src/components/posture/AnnotatedPhoto.tsx`: render plain `<img src={src} alt={alt} />` (consuming 0 Next Image Optimization quota) with a sibling `<svg viewBox={`0 0 ${imageWidth} ${imageHeight}`}>` drawing `OVERLAY_STYLE` alternating `#1F2937`/`#FFFFFF` dashed lines, `#EF4444` segments, and `#FACC15`/`#CA8A04` dots.
- `src/components/posture/LandmarkEditor.tsx`: overlay interactive `role="slider"` SVG/HTML handles strictly for `DRAGGABLE_LANDMARKS_BY_VIEW[view]`, supporting pointer drag (`setPointerCapture`) and arrow-key fine nudging (`0.002` step, `0.01` with Shift), clamped to `[0.02, 0.98]`, with a Reset button calling `onResetView`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/posture/__tests__/visuals.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/visuals/ src/components/posture/
git commit -m "feat(ui): add shared ideal posture SVGs, annotated photo overlay, and draggable landmark editor"
```

---

### Task 9: Authentication UI & App Shell Navigation

**Files:**
- Create: `src/components/layout/AppHeader.tsx`, `src/components/auth/AuthForm.tsx`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`
- Test: `src/components/auth/__tests__/AuthForm.test.tsx`

**Interfaces:**
- Consumes: Task 5 (`authClient`, `getEnabledOAuthProviders`, `getServerSession`, `SessionUser`)
- Produces:
  - `src/components/layout/AppHeader.tsx`: `AppHeader({ user }: { user: SessionUser })`
  - `src/components/auth/AuthForm.tsx`: `AuthForm({ mode, oauthProviders }: { mode: 'login' | 'signup'; oauthProviders: { google: boolean; github: boolean } })`
  - Pages: `/login`, `/signup`

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
// src/components/auth/__tests__/AuthForm.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { AuthForm } from '../AuthForm';

const signInEmail = vi.fn().mockResolvedValue({ data: {}, error: null });
vi.mock('../../../lib/auth-client', () => ({
  authClient: { signIn: { email: (...args: unknown[]) => signInEmail(...args), social: vi.fn() }, signUp: { email: vi.fn() } },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe('AuthForm', () => {
  it('hides OAuth buttons when env providers are disabled and renders them when enabled', () => {
    const { queryByRole, rerender } = render(<AuthForm mode="login" oauthProviders={{ google: false, github: false }} />);
    expect(queryByRole('button', { name: /google/i })).toBeNull();
    rerender(<AuthForm mode="login" oauthProviders={{ google: true, github: true }} />);
    expect(queryByRole('button', { name: /google/i })).not.toBeNull();
    expect(queryByRole('button', { name: /github/i })).not.toBeNull();
  });

  it('submits email/password login via Better Auth client', async () => {
    const { getByLabelText, getByRole } = render(<AuthForm mode="login" oauthProviders={{ google: false, github: false }} />);
    fireEvent.change(getByLabelText(/email/i), { target: { value: 'a@b.com' } });
    fireEvent.change(getByLabelText(/password/i), { target: { value: 'Secret123!' } });
    fireEvent.click(getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(signInEmail).toHaveBeenCalledWith({ email: 'a@b.com', password: 'Secret123!' }));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/auth/__tests__/AuthForm.test.tsx`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `AuthForm`, `/login`, `/signup`, and `AppHeader`**

- `src/components/auth/AuthForm.tsx`: controlled email/password (plus name for `signup`) form calling `authClient.signIn.email` / `authClient.signUp.email`, inline error display, optional Google/GitHub OAuth buttons rendered only when `oauthProviders.google` / `.github` is true.
- `src/app/(auth)/login/page.tsx` & `signup/page.tsx`: Server Components redirecting to `/` if already signed in, passing `getEnabledOAuthProviders()` to `AuthForm`.
- `src/components/layout/AppHeader.tsx`: top navigation bar with links to Dashboard (`/`), New Assessment (`/assessments/new`), Compare (`/compare`), and Sign Out button (`authClient.signOut()`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/auth/__tests__/AuthForm.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/auth/ src/components/layout/ src/app/\(auth\)/
git commit -m "feat(auth-ui): add login/signup pages with conditional OAuth and app header"
```

---

### Task 10: Dashboard & Longitudinal Trend History (`/`)

**Files:**
- Create: `src/components/dashboard/ScoreTrendChart.tsx`, `src/components/dashboard/AssessmentHistoryList.tsx`, `src/app/page.tsx`
- Test: `src/components/dashboard/__tests__/dashboard.test.tsx`

**Interfaces:**
- Consumes: Task 3 (`getScoreBand`), Task 5 (`getDb`, `getServerSession`), Task 6 (`getBlobStorage`), Task 7 (`createAssessmentsService`, `AssessmentSummary`, `TrendPoint`), Task 9 (`AppHeader`), Task 13 (`exportAssessmentPdf` lazy-imported on click)
- Produces:
  - `src/components/dashboard/ScoreTrendChart.tsx`: `ScoreTrendChart({ points, onSelectAssessment? }: { points: TrendPoint[]; onSelectAssessment?: (id: string) => void })`
  - `src/components/dashboard/AssessmentHistoryList.tsx`: `AssessmentHistoryList({ initialItems, initialTotal }: { initialItems: AssessmentSummary[]; initialTotal: number })`
  - Page: `/` (`src/app/page.tsx`)

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
// src/components/dashboard/__tests__/dashboard.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { ScoreTrendChart } from '../ScoreTrendChart';
import { AssessmentHistoryList } from '../AssessmentHistoryList';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe('Dashboard components', () => {
  it('ScoreTrendChart handles 0, 1, and multiple points with zero NaN SVG coordinates', () => {
    const { container, rerender } = render(<ScoreTrendChart points={[]} />);
    expect(container.textContent).toMatch(/no assessments yet/i);

    rerender(<ScoreTrendChart points={[{ id: '1', takenAt: '2026-12-01T10:00:00Z', label: 'Base', overallScore: 73.3, deviationsCount: 10 }]} />);
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('circle').length).toBe(1);

    rerender(<ScoreTrendChart points={[
      { id: '1', takenAt: '2026-12-01T10:00:00Z', label: 'Base', overallScore: 73.3, deviationsCount: 10 },
      { id: '2', takenAt: '2026-12-27T10:00:00Z', label: 'Week 4', overallScore: 84.5, deviationsCount: 5 },
    ]} />);
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('circle').length).toBe(2);
  });

  it('AssessmentHistoryList filters by search text, sorts, and enables Compare when exactly 2 items selected', () => {
    const items = [
      { id: 'a1', label: 'Baseline', notes: '', takenAt: '2026-12-01T10:00:00Z', overallScore: 73.3, deviationsCount: 10, frontThumbnailUrl: '/t1.jpg' },
      { id: 'a2', label: 'Week 4', notes: 'After stretches', takenAt: '2026-12-27T10:00:00Z', overallScore: 86.1, deviationsCount: 4, frontThumbnailUrl: '/t2.jpg' },
    ];
    const { getByPlaceholderText, getAllByRole, queryByText, getByRole } = render(<AssessmentHistoryList initialItems={items} initialTotal={2} />);
    const checkboxes = getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);
    expect(getByRole('link', { name: /compare selected/i }).getAttribute('href')).toBe('/compare?a=a1&b=a2');
    fireEvent.change(getByPlaceholderText(/search/i), { target: { value: 'Week 4' } });
    expect(queryByText('Baseline')).toBeNull();
    expect(queryByText('Week 4')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/dashboard/__tests__/dashboard.test.tsx`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `ScoreTrendChart`, `AssessmentHistoryList`, and `/` Dashboard page**

- `src/components/dashboard/ScoreTrendChart.tsx`: responsive pure-SVG chart (0–100% Y-axis with 65% and 85% reference lines, smooth polyline + color-coded points via `getScoreBand`, safe single-point center X, interactive hover/focus tooltip showing date/label/score/deviations).
- `src/components/dashboard/AssessmentHistoryList.tsx`: client search filter (label/notes), sort dropdown (`date_desc`, `date_asc`, `score_desc`, `score_asc`), plain `<img src={item.frontThumbnailUrl} />` thumbnails, score badge, deviation count, compare checkbox selection (max 2 → `/compare?a=older&b=newer`), View link, Export PDF button (fetches `GET /api/assessments/${item.id}`, then lazily `await import('@/lib/pdf/export-pdf')` → `exportAssessmentPdf(detail)`), and Delete button with confirmation calling `DELETE /api/assessments/[id]`.
- `src/app/page.tsx`: Server Component calling `getServerSession()` (redirect to `/login` if null), loading initial assessments + trend via `createAssessmentsService`, rendering `AppHeader`, latest-assessment hero summary card, `ScoreTrendChart`, and `AssessmentHistoryList`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/dashboard/__tests__/dashboard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/dashboard/ src/app/page.tsx
git commit -m "feat(dashboard): add posture score trend chart and filterable assessment history"
```

---

### Task 11: Guided 4-Photo New Assessment Wizard (`/assessments/new`)

**Files:**
- Create: `src/components/wizard/CaptureChecklist.tsx`, `src/components/wizard/PhotoSlotCard.tsx`, `src/components/wizard/NewAssessmentWizard.tsx`, `src/app/assessments/new/page.tsx`
- Test: `src/components/wizard/__tests__/NewAssessmentWizard.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`validateViewPose`, `deriveFaceBlurBox`, `ViewPoseRecord`, `FrontBlurStyle`), Task 3 (`analyzePosture`), Task 4 (`normalizeImageToCanvas`, `renderBlurredJpeg`, `detectPoseOnCanvas`), Task 5 (`getServerSession`), Task 6 (`uploadPhotoBlob`), Task 8 (`LandmarkEditor`), Task 9 (`AppHeader`)
- Produces:
  - `src/components/wizard/NewAssessmentWizard.tsx`: `NewAssessmentWizard({ userId }: { userId: string })`
  - Page: `/assessments/new`

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
// src/components/wizard/__tests__/NewAssessmentWizard.test.tsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { NewAssessmentWizard } from '../NewAssessmentWizard';
import { makeSyntheticView } from '../../../lib/posture/__tests__/fixtures';

const detectPoseOnCanvas = vi.fn();
const normalizeImageToCanvas = vi.fn();
const renderBlurredJpeg = vi.fn();
const uploadPhotoBlob = vi.fn();
vi.mock('../../../lib/cv/pose-detector', () => ({ detectPoseOnCanvas: (...a: unknown[]) => detectPoseOnCanvas(...a) }));
vi.mock('../../../lib/cv/image-preprocess', () => ({
  normalizeImageToCanvas: (...a: unknown[]) => normalizeImageToCanvas(...a),
  renderBlurredJpeg: (...a: unknown[]) => renderBlurredJpeg(...a),
}));
vi.mock('../../../lib/storage/client-upload', () => ({ uploadPhotoBlob: (...a: unknown[]) => uploadPhotoBlob(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('NewAssessmentWizard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    normalizeImageToCanvas.mockResolvedValue({ canvas: { toDataURL: () => 'data:image/jpeg;base64,AA' }, width: 900, height: 1200 });
    renderBlurredJpeg.mockResolvedValue(new Blob(['blurred'], { type: 'image/jpeg' }));
    uploadPhotoBlob.mockImplementation((_b: Blob, p: string) => Promise.resolve({ pathname: p, byteSize: 7 }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('defaults Face Blur ON, re-derives faceBlurBox on front/back swap, and bakes blur strictly before uploading', async () => {
    const frontPose = makeSyntheticView('front');
    const backPose = makeSyntheticView('back');
    const leftPose = makeSyntheticView('left_side');
    const rightPose = makeSyntheticView('right_side');
    detectPoseOnCanvas
      .mockResolvedValueOnce({ poseCount: 1, landmarks: backPose.autoLandmarks, worldLandmarks: backPose.worldLandmarks, delegateUsed: 'CPU', modelVariantUsed: 'heavy' })
      .mockResolvedValueOnce({ poseCount: 1, landmarks: leftPose.autoLandmarks, worldLandmarks: leftPose.worldLandmarks, delegateUsed: 'CPU', modelVariantUsed: 'heavy' })
      .mockResolvedValueOnce({ poseCount: 1, landmarks: rightPose.autoLandmarks, worldLandmarks: rightPose.worldLandmarks, delegateUsed: 'CPU', modelVariantUsed: 'heavy' })
      .mockResolvedValueOnce({ poseCount: 1, landmarks: frontPose.autoLandmarks, worldLandmarks: frontPose.worldLandmarks, delegateUsed: 'CPU', modelVariantUsed: 'heavy' });

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'new-1' }) });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole } = render(<NewAssessmentWizard userId="u1" />);
    expect((getByLabelText(/blur face before upload/i) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(getByRole('button', { name: /continue to photos/i }));

    for (const label of [/front photo/i, /left side photo/i, /right side photo/i, /back photo/i]) {
      fireEvent.change(getByLabelText(label), { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
    }

    // Swapped front/back shows 1-click swap button and must re-derive non-null front blurBox & null back blurBox
    const swapBtn = await findByRole('button', { name: /swap with back/i });
    fireEvent.click(swapBtn);

    const reviewBtn = await findByRole('button', { name: /review landmarks/i });
    expect((reviewBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(reviewBtn);

    fireEvent.click(getByRole('button', { name: /save assessment/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/assessments', expect.objectContaining({ method: 'POST' })));
    expect(renderBlurredJpeg).toHaveBeenCalledTimes(4);
    expect(uploadPhotoBlob).toHaveBeenCalledTimes(4);
    const blurBoxes = renderBlurredJpeg.mock.calls.map((c) => c[1]);
    expect(blurBoxes.filter((b) => b !== null)).toHaveLength(3); // front, left_side, right_side
    expect(blurBoxes.filter((b) => b === null)).toHaveLength(1); // back only
    for (let i = 0; i < 4; i++) {
      expect(renderBlurredJpeg.mock.invocationCallOrder[i]).toBeLessThan(uploadPhotoBlob.mock.invocationCallOrder[i]);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/wizard/__tests__/NewAssessmentWizard.test.tsx`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement wizard steps (`CaptureChecklist`, `PhotoSlotCard`, `NewAssessmentWizard`) and `/assessments/new` page**

- `CaptureChecklist.tsx`: label, date (`takenAt`), notes, capture guide tips (rear camera / non-mirrored, fitted clothes, bare feet straight ahead, level tripod, full body head-to-ankle), Face Blur toggle (default ON) + front blur style (`full_face` / `eye_strip`).
- `PhotoSlotCard.tsx`: file picker/dropzone, horizontal-flip toggle (re-runs normalize + detect + `validateViewPose` + `deriveFaceBlurBox` cleanly), blocking error list, soft warning badges, and 1-click swap button whenever `validation.suggestedSwapView` is set.
- `NewAssessmentWizard.tsx`: 4-step flow — Step 1 Setup → Step 2 Upload & Detect (blocks advancing until all 4 views have `validation.valid === true`; swapping two views OR changing `frontBlurStyle` MUST recompute BOTH `validateViewPose` AND `deriveFaceBlurBox` for the affected slots so a photo swapped from `back` into `front` always gets a valid front face-blur box!) → Step 3 Interactive `LandmarkEditor` per view with live synchronous `analyzePosture()` score/deviation sidebar + Reset → Step 4 Save (iterates `['front', 'left_side', 'right_side', 'back']`, calling `renderBlurredJpeg` on each unblurred canvas with `faceBlurApplied ? faceBlurBox : null` strictly before calling `uploadPhotoBlob` to `users/${userId}/assessments/${draftId}/${view}.jpg` while caching already-uploaded pathnames in state so Retry only uploads failed views, submits `POST /api/assessments`, redirects to `/assessments/[id]`).
- `src/app/assessments/new/page.tsx`: Server Component verifying `getServerSession()` (redirect to `/login` if null) and rendering `AppHeader` + `<NewAssessmentWizard userId={session.user.id} />`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/wizard/__tests__/NewAssessmentWizard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/wizard/ src/app/assessments/new/
git commit -m "feat(wizard): add 4-photo guided assessment wizard with swap detection, live landmark editor, and blur-before-upload"
```

---

### Task 12: Full Assessment Report View (`/assessments/[id]`) & Side-by-Side Comparison View (`/compare`)

**Files:**
- Create: `src/components/report/DeviationCard.tsx`, `src/components/report/AssessmentReportClient.tsx`, `src/app/assessments/[id]/page.tsx`, `src/components/compare/CompareClient.tsx`, `src/app/compare/page.tsx`
- Test: `src/components/report/__tests__/report-and-compare.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`DeviationResult`), Task 3 (`analyzePosture`, `AssessmentComparison`, `getEducationalCopy`, `NON_DIAGNOSTIC_DISCLAIMER`, `getScoreBand`), Task 5 (`getDb`, `getServerSession`), Task 6 (`getBlobStorage`), Task 7 (`createAssessmentsService`, `AssessmentSummary`, `AssessmentViewDto`, `AssessmentDetail`), Task 8 (`IdealPostureSvg`, `AnnotatedPhoto`, `LandmarkEditor`), Task 9 (`AppHeader`), Task 13 (`exportAssessmentPdf` lazy-imported on click)
- Produces:
  - `src/components/report/DeviationCard.tsx`: `DeviationCard({ index, deviation, view, showEducationalCopy }: { index: number; deviation: DeviationResult; view: AssessmentViewDto; showEducationalCopy: boolean })`
  - `src/components/report/AssessmentReportClient.tsx`: `AssessmentReportClient({ initialAssessment }: { initialAssessment: AssessmentDetail })`
  - `src/components/compare/CompareClient.tsx`: `CompareClient({ assessmentsList, initialBaseline, initialFollowUp, initialComparison }: { assessmentsList: AssessmentSummary[]; initialBaseline: AssessmentDetail | null; initialFollowUp: AssessmentDetail | null; initialComparison: AssessmentComparison | null })`
  - Pages: `/assessments/[id]`, `/compare`

- [ ] **Step 1: Write the failing test**

```tsx
// @vitest-environment jsdom
// src/components/report/__tests__/report-and-compare.test.tsx
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { AssessmentReportClient } from '../AssessmentReportClient';
import { CompareClient } from '../../compare/CompareClient';
import { analyzePosture } from '../../../lib/posture/analyze';
import { compareAssessments } from '../../../lib/posture/compare';
import { NON_DIAGNOSTIC_DISCLAIMER } from '../../../lib/posture/educational-copy';
import { makeSyntheticQuad } from '../../../lib/posture/__tests__/fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

function makeDetail(id: string, forwardHeadDeg: number) {
  const quad = makeSyntheticQuad({
    upperRotDeg: 9, lowerRotDeg: 11, thoracicLeanDeg: 2.5, headTiltDeg: 3.5,
    roundedShDeg: 7.5, forwardHeadDeg, shoulderImbDeg: 2.5, hipImbDeg: 2.5,
    kneeVarusDeg: 5.5, swaybackDeg: 7.5,
  });
  const res = analyzePosture(quad);
  return {
    id, label: `Run ${id}`, notes: '', takenAt: '2026-12-27T09:17:00Z',
    overallScore: res.score, deviationsCount: res.deviationsCount,
    estimatedCameraRollDeg: res.estimatedCameraRollDeg, globalWarnings: res.globalWarnings,
    faceBlurApplied: true,
    views: Object.fromEntries(Object.entries(quad).map(([k, v]) => [k, { ...v, blobPathname: `users/u1/${k}.jpg`, blobByteSize: 1000, photoUrl: `/img/${k}.jpg`, photoProxyUrl: `/api/assessments/${id}/photos/${k}`, validationWarnings: [] }])),
    deviations: res.deviations,
  } as never;
}

describe('AssessmentReportClient & CompareClient', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('renders TOC 1..10 (no 0. bug), toggles educational guidance, shows verbatim disclaimer, and PATCHes landmarks without uploading', async () => {
    const detail = makeDetail('a1', 15);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => detail });
    vi.stubGlobal('fetch', fetchMock);

    const { getByText, queryAllByText, getByLabelText, getByRole } = render(<AssessmentReportClient initialAssessment={detail} />);
    expect(getByText(/10\.\s*Swayback posture/i)).toBeTruthy();
    expect(getByText(NON_DIAGNOSTIC_DISCLAIMER)).toBeTruthy();
    expect(queryAllByText(/How does it affect you\?/i).length).toBe(10);

    fireEvent.click(getByLabelText(/hide educational guidance/i));
    expect(queryAllByText(/How does it affect you\?/i).length).toBe(0);

    fireEvent.click(getByRole('button', { name: /edit landmarks/i }));
    fireEvent.click(getByRole('button', { name: /save landmarks/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/assessments/a1', expect.objectContaining({ method: 'PATCH' })));
  });

  it('CompareClient renders score delta and improved/worsened badges', () => {
    const base = makeDetail('a1', 18) as unknown as { overallScore: number; deviationsCount: number; deviations: ReturnType<typeof analyzePosture>['deviations'] };
    const next = makeDetail('a2', 9) as unknown as typeof base;
    const cmp = compareAssessments(base, next);
    const { getByText } = render(
      <CompareClient assessmentsList={[]} initialBaseline={base as never} initialFollowUp={next as never} initialComparison={cmp} />,
    );
    expect(getByText(/improved/i)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/report/__tests__/report-and-compare.test.tsx`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement Report view (`/assessments/[id]`) and Comparison view (`/compare`)**

- `DeviationCard.tsx`: title, severity badge, signed `metricDeg` + direction, side-by-side `IdealPostureSvg` + `AnnotatedPhoto` (direct signed `view.photoUrl`), directional `findingText`, and (when `showEducationalCopy` is true) static `getEducationalCopy(id, direction)` "How does it affect you?" & "Why did it happen?" lists.
- `AssessmentReportClient.tsx`: cover card (score + color band, deviation count, inline label/notes edit, 2×2 photo grid using plain `<img>`, camera-roll/stance advisory banner), action bar (`Edit Landmarks`, `Export PDF` calling lazy `await import('@/lib/pdf/export-pdf')` → `exportAssessmentPdf(assessment, { showEducationalCopy })`, `Compare`, `Delete`, `"Hide educational guidance"` toggle), numbered `1..N` TOC links, collapsible `"Within normal range (M)"` accordion, inline landmark-editing drawer (previewing live `analyzePosture()` and saving via `PATCH /api/assessments/[id]` with zero Blob re-uploads), and verbatim `NON_DIAGNOSTIC_DISCLAIMER` footer.
- `CompareClient.tsx`: dropdown selectors for Baseline & Follow-up (updating `/compare?a=...&b=...`), delta hero cards (`Score`, `Deviations`, `Days elapsed`), 10-deviation delta table (`Baseline °`, `Follow-up °`, `Delta °`, `Improved` / `Unchanged` / `Worsened`), and click-to-inspect side-by-side `AnnotatedPhoto` panel for the selected deviation.
- Server pages `src/app/assessments/[id]/page.tsx` and `src/app/compare/page.tsx`: verify `getServerSession()` (redirect to `/login` if null), load authorized data via `createAssessmentsService` (`notFound()` if missing/unowned), render `AppHeader` + client views. When `/compare` is visited without `?a=&b=`, auto-select `items[1].id` (baseline) and `items[0].id` (follow-up), or render a guided empty state linking to `/assessments/new` when the user has fewer than 2 assessments.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/report/__tests__/report-and-compare.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/report/ src/components/compare/ src/app/assessments/\[id\]/ src/app/compare/
git commit -m "feat(report,compare): add full assessment report with inline landmark editor and side-by-side comparison"
```

---

### Task 13: Client-Side PDF Export (`@react-pdf/renderer` + Same-Origin Canvas Overlay Baking)

**Files:**
- Create: `src/lib/pdf/bake-overlays.ts`, `src/lib/pdf/PostureReportDocument.tsx`, `src/lib/pdf/export-pdf.ts`
- Test: `src/lib/pdf/__tests__/export-pdf.test.ts`

**Interfaces:**
- Consumes: Task 2 (`ViewType`, `DeviationId`, `Severity`, `DeviationResult`, `OverlayPrimitive`), Task 3 (`OVERLAY_STYLE`, `getEducationalCopy`, `NON_DIAGNOSTIC_DISCLAIMER`, `getScoreBand`), Task 7 (`AssessmentDetail`), Task 8 (`getIdealDiagramSpec`)
- Produces:
  - `src/lib/pdf/bake-overlays.ts`: `BakedPdfImages` (`{ coverByView: Record<ViewType, string>; deviationById: Record<string, string> }`), `loadSameOriginPhoto(proxyUrl: string): Promise<ImageBitmap>`, `bakeAnnotatedPhotoJpeg(bitmap: ImageBitmap, overlays: OverlayPrimitive[], opts?: { maxHeight?: number; quality?: number }): string`, `bakeAssessmentPdfImages(assessment: AssessmentDetail): Promise<BakedPdfImages>`
  - `src/lib/pdf/PostureReportDocument.tsx`: `buildTocEntries(deviations: DeviationResult[]): Array<{ index: number; id: DeviationId; label: string; severity: Severity; metricDeg: number }>`, `PostureReportDocument({ assessment, images, showEducationalCopy }: { assessment: AssessmentDetail; images: BakedPdfImages; showEducationalCopy: boolean })`
  - `src/lib/pdf/export-pdf.ts`: `exportAssessmentPdf(assessment: AssessmentDetail, opts?: { showEducationalCopy?: boolean }): Promise<void>`

- [ ] **Step 1: Write the failing test**

```tsx
// src/lib/pdf/__tests__/export-pdf.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import { PostureReportDocument, buildTocEntries } from '../PostureReportDocument';
import { bakeAssessmentPdfImages } from '../bake-overlays';
import { exportAssessmentPdf } from '../export-pdf';
import { analyzePosture } from '../../posture/analyze';
import { makeSyntheticQuad } from '../../posture/__tests__/fixtures';

// Minimal valid 1x1 JPEG data URL for Node PDF rendering smoke tests
const TINY_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function makeAssessment(deviationsMode: 'none' | 'all10') {
  const quad = deviationsMode === 'none'
    ? makeSyntheticQuad()
    : makeSyntheticQuad({
        upperRotDeg: 9, lowerRotDeg: 11, thoracicLeanDeg: 2.5, headTiltDeg: 3.5,
        roundedShDeg: 7.5, forwardHeadDeg: 14, shoulderImbDeg: 2.5, hipImbDeg: 2.5,
        kneeVarusDeg: 5.5, swaybackDeg: 7.5,
      });
  const res = analyzePosture(quad);
  return {
    id: 'a1', label: 'Baseline', notes: '', takenAt: '2026-12-27T09:17:00Z',
    overallScore: res.score, deviationsCount: res.deviationsCount,
    estimatedCameraRollDeg: res.estimatedCameraRollDeg, globalWarnings: res.globalWarnings,
    faceBlurApplied: true,
    views: Object.fromEntries(Object.entries(quad).map(([k, v]) => [k, {
      ...v, blobPathname: `users/u1/${k}.jpg`, blobByteSize: 1000,
      photoUrl: `https://store.private.blob.vercel-storage.com/users/u1/${k}.jpg?sig=1`,
      photoProxyUrl: `/api/assessments/a1/photos/${k}`,
      validationWarnings: [],
    }])),
    deviations: res.deviations,
  } as never;
}

describe('Client-side PDF export (Review Focus #5)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('fetches photos strictly via same-origin photoProxyUrl (never cross-origin blob.vercel-storage.com)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['jpg']) });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 900, height: 1200, close: vi.fn() }));
    const ctxStub = { drawImage: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn() };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub, toDataURL: () => TINY_JPEG }) });

    await bakeAssessmentPdfImages(makeAssessment('all10'));
    const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calledUrls).toHaveLength(4);
    expect(calledUrls.every((u) => u.startsWith('/api/assessments/a1/photos/'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('vercel-storage.com'))).toBe(false);
  });

  it('numbers TOC 1..10 (never 0.) and renders valid %PDF bytes for 0-deviation (3 pages) and 10-deviation (13 pages) reports', async () => {
    const all10 = makeAssessment('all10') as { deviations: ReturnType<typeof analyzePosture>['deviations'] };
    const toc = buildTocEntries(all10.deviations);
    expect(toc).toHaveLength(10);
    expect(toc[9].label).toBe('10. Swayback posture');
    expect(toc.some((e) => e.label.startsWith('0.'))).toBe(false);

    for (const [mode, expectedPages] of [['none', 3], ['all10', 13]] as const) {
      const assessment = makeAssessment(mode);
      const images = {
        coverByView: { front: TINY_JPEG, left_side: TINY_JPEG, right_side: TINY_JPEG, back: TINY_JPEG },
        deviationById: Object.fromEntries((assessment as { deviations: Array<{ id: string }> }).deviations.map((d) => [d.id, TINY_JPEG])),
      };
      const stream = await pdf(React.createElement(PostureReportDocument, { assessment, images, showEducationalCopy: true })).toBuffer();
      const chunks: Buffer[] = [];
      for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
      const buf = Buffer.concat(chunks);
      expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      const pageMatches = buf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? [];
      expect(pageMatches.length).toBe(expectedPages);
    }
  });

  it('revokes temporary object URL after download', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['jpg']) }));
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 900, height: 1200, close: vi.fn() }));
    const ctxStub = { drawImage: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn() };
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      createElement: (tag: string) => tag === 'a'
        ? { click: vi.fn(), href: '', download: '' }
        : { width: 0, height: 0, getContext: () => ctxStub, toDataURL: () => TINY_JPEG },
    });
    await exportAssessmentPdf(makeAssessment('none'));
    expect(revoke).toHaveBeenCalledWith('blob:mock');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/pdf/__tests__/export-pdf.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `bake-overlays.ts`, `PostureReportDocument.tsx`, and `export-pdf.ts`**

- `src/lib/pdf/bake-overlays.ts`: fetch each of the 4 views strictly from `view.photoProxyUrl` (`/api/assessments/[id]/photos/[view]`) with `{ credentials: 'same-origin' }`, decode via `createImageBitmap`, bake 4 plain cover JPEGs (`maxHeight: 800`, quality `0.85`) and 1 annotated JPEG per detected deviation (`maxHeight: 1000`, quality `0.85`) drawing `OVERLAY_STYLE` primitives onto Canvas 2D, and close bitmaps in `finally`.
- `src/lib/pdf/PostureReportDocument.tsx`: `'use client'` at module top, place `'use no memo'` as the first line **inside the `PostureReportDocument` function body** (React Compiler function-level directive), export pure `buildTocEntries(deviations)` (1-indexed `${i + 1}. ${d.title}` over `detected` deviations — fixes `0.` bug), and render Flexbox-only A4 `@react-pdf/renderer` document:
  - Page 1: Cover (score, deviation count, advisories, 2×2 cover photo grid sized to fit cleanly on 1 page).
  - Page 2: Contents (`buildTocEntries(assessment.deviations)` with severity & degree, plus compact "Within normal range" table; if `N === 0`, clean "No significant deviations detected" state).
  - Pages `3..(2+N)`: one `<Page>` per detected deviation (guaranteed 1 page per deviation, zero orphan bullets!) with side-by-side vector `<Svg viewBox="0 0 240 480">` from `getIdealDiagramSpec` + `<Image src={images.deviationById[d.id]} />`, degree & severity pill, finding text, and (when `showEducationalCopy`) "How does it affect you?" + "Why did it happen?" bullets (`wrap={false}` on heading+bullets).
  - Final Page: "What happens next" + verbatim `NON_DIAGNOSTIC_DISCLAIMER`.
  - Fixed repeating footer on every page (`fixed` prop) with label/date on left and `render={({ pageNumber, totalPages }) => \`Page ${pageNumber} of ${totalPages}\`}` on right.
- `src/lib/pdf/export-pdf.ts`: dynamically `import('@react-pdf/renderer')` + `import('./PostureReportDocument')`, bake images, call `await pdf(...).toBlob()`, download `posture-assessment-${date}.pdf`, and call `URL.revokeObjectURL(url)` inside `finally`.

- [ ] **Step 4: Run test & full project verification**

Run: `npx vitest run && npm run build`
Expected: All Vitest suites PASS (0 failures) and Next.js 16 production build succeeds cleanly without importing `@react-pdf/renderer` into server bundles.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pdf/
git commit -m "feat(pdf): add client-side React-PDF report generator with same-origin canvas overlay baking"
```
