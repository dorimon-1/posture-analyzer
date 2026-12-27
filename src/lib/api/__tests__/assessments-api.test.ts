import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppDatabase } from '@/db';
import type { BlobStorage } from '@/lib/storage/blob-storage';
import type { SessionUser } from '@/lib/session';

// Mutable test doubles for HTTP route handler integration tests
const routeTestState: {
  sessionUser: SessionUser | null;
  db: AppDatabase | null;
  storage: BlobStorage | null;
} = {
  sessionUser: null,
  db: null,
  storage: null,
};

vi.mock('@/lib/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/session')>();
  return {
    ...actual,
    requireSession: vi.fn(async () => {
      if (!routeTestState.sessionUser) {
        throw new actual.UnauthorizedError();
      }
      return routeTestState.sessionUser;
    }),
  };
});

vi.mock('@/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db')>();
  return {
    ...actual,
    getDb: vi.fn(() => {
      if (routeTestState.db) return routeTestState.db;
      return actual.getDb();
    }),
  };
});

vi.mock('@/lib/storage/blob-storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/storage/blob-storage')>();
  return {
    ...actual,
    getBlobStorage: vi.fn(() => {
      if (routeTestState.storage) return routeTestState.storage;
      return actual.getBlobStorage();
    }),
  };
});

import { createTestDb } from '../../../db';
import { user } from '../../../db/schema';
import { LocalFsBlobStorage } from '../../storage/local-fs-blob';
import {
  createAssessmentsService,
  ForbiddenError,
  NotFoundError,
} from '../assessments-service';
import {
  createAssessmentSchema,
  patchAssessmentSchema,
  listAssessmentsQuerySchema,
  uuidParamSchema,
  viewTypeSchema,
} from '../assessment-schemas';
import { makeSyntheticQuad } from '../../posture/__tests__/fixtures';
import {
  GET as listRouteGET,
  POST as createRoutePOST,
} from '../../../app/api/assessments/route';
import {
  GET as detailRouteGET,
  PATCH as detailRoutePATCH,
  DELETE as detailRouteDELETE,
} from '../../../app/api/assessments/[id]/route';
import { GET as photoRouteGET } from '../../../app/api/assessments/[id]/photos/[view]/route';
import { GET as compareRouteGET } from '../../../app/api/assessments/compare/route';

async function buildCreatePayload(
  storage: LocalFsBlobStorage,
  uid: string,
  draft: string,
  opts?: {
    forwardHeadDeg?: number;
    takenAt?: string;
    notes?: string;
    label?: string;
    extraFields?: Record<string, unknown>;
  },
) {
  const quad = makeSyntheticQuad({ forwardHeadDeg: opts?.forwardHeadDeg ?? 0 });
  const views = {} as Record<string, unknown>;
  for (const v of ['front', 'left_side', 'right_side', 'back'] as const) {
    const p = `users/${uid}/drafts/${draft}/${v}.jpg`;
    await storage.putLocal(p, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    views[v] = {
      ...quad[v],
      blobPathname: p,
      blobByteSize: 4,
      validationWarnings: [],
    };
  }
  return {
    label: opts?.label ?? draft,
    notes: opts?.notes ?? null,
    takenAt: opts?.takenAt,
    faceBlurApplied: true,
    views,
    ...(opts?.extraFields ?? {}),
  };
}

describe('assessment-schemas validation', () => {
  it('validates UUID params, ViewType params, and query defaults safely', () => {
    expect(uuidParamSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success).toBe(true);
    expect(uuidParamSchema.safeParse('not-a-uuid').success).toBe(false);

    expect(viewTypeSchema.safeParse('front').success).toBe(true);
    expect(viewTypeSchema.safeParse('left_side').success).toBe(true);
    expect(viewTypeSchema.safeParse('top_down').success).toBe(false);

    // Empty strings from URLSearchParams must not coerce to 0
    const parsedQuery = listAssessmentsQuerySchema.parse({
      sort: undefined,
      search: '',
      minScore: '',
      maxScore: '',
      limit: '',
      offset: '',
    });
    expect(parsedQuery.sort).toBe('date_desc');
    expect(parsedQuery.minScore).toBeUndefined();
    expect(parsedQuery.maxScore).toBeUndefined();
    expect(parsedQuery.limit).toBe(20);
    expect(parsedQuery.offset).toBe(0);
  });

  it('rejects label > 120 chars, notes > 2000 chars, or non-33 landmark arrays', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-test-'));
    const storage = new LocalFsBlobStorage(tmp);
    const payload = await buildCreatePayload(storage, 'u1', 'd1');

    expect(
      createAssessmentSchema.safeParse({ ...payload, label: 'x'.repeat(121) }).success,
    ).toBe(false);
    expect(
      createAssessmentSchema.safeParse({ ...payload, notes: 'y'.repeat(2001) }).success,
    ).toBe(false);

    const badLandmarks = structuredClone(payload);
    (badLandmarks.views.front as { autoLandmarks: unknown[] }).autoLandmarks.pop();
    expect(createAssessmentSchema.safeParse(badLandmarks).success).toBe(false);

    expect(
      patchAssessmentSchema.safeParse({
        manualOverridesByView: { left_side: {} },
      }).success,
    ).toBe(true);
    expect(
      patchAssessmentSchema.safeParse({
        manualOverridesByView: { left_side: { 33: { x: 0.5, y: 0.5 } } },
      }).success,
    ).toBe(false);

    fs.rmSync(tmp, { recursive: true, force: true });
  });
});

describe('assessments-service integration (PGlite + LocalFsBlobStorage)', () => {
  let closeDb: (() => Promise<void>) | undefined;
  let tmpDirs: string[] = [];

  afterEach(async () => {
    routeTestState.sessionUser = null;
    routeTestState.db = null;
    routeTestState.storage = null;
    await closeDb?.();
    closeDb = undefined;
    for (const d of tmpDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    tmpDirs = [];
  });

  function makeTempStorage() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-blobs-'));
    tmpDirs.push(dir);
    return new LocalFsBlobStorage(dir);
  }

  it('creates (authoritative server score), lists with trend, patches & resets manualOverrides without re-upload, streams photo with 304, compares, and deletes blobs idempotently', async () => {
    const { db, close } = await createTestDb();
    closeDb = close;
    const storage = makeTempStorage();
    const svc = createAssessmentsService(db, storage);

    const now = new Date();
    await db.insert(user).values([
      { id: 'u1', name: 'A', email: 'a@test.com', emailVerified: false, createdAt: now, updatedAt: now },
      { id: 'u2', name: 'B', email: 'b@test.com', emailVerified: false, createdAt: now, updatedAt: now },
    ]);

    // Authoritative server score ignores client-supplied score
    const payload1 = await buildCreatePayload(storage, 'u1', 'd1', {
      forwardHeadDeg: 16,
      takenAt: '2026-12-01T10:00:00.000Z',
      notes: 'Initial baseline',
      extraFields: { overallScore: 100 },
    });
    const a1 = await svc.createForUser('u1', payload1 as never);
    expect(a1.overallScore).toBeLessThan(100);
    expect(a1.deviations).toHaveLength(10);
    expect(a1.deviations.map((d) => d.orderIndex)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(a1.deviations[0].id).toBe('upper_body_rotation');
    expect(typeof a1.takenAt).toBe('string');
    expect(a1.takenAt).toBe('2026-12-01T10:00:00.000Z');
    expect(a1.views.front.photoProxyUrl).toBe(`/api/assessments/${a1.id}/photos/front`);
    expect(a1.views.front.photoUrl).toBe(`/api/assessments/${a1.id}/photos/front`);

    // Cross-user isolation & blobPathname prefix / traversal injection
    await expect(svc.getForUser('u2', a1.id)).resolves.toBeNull();
    await expect(svc.getAssessmentById('u2', a1.id)).resolves.toBeNull();

    const crossUserPayload = await buildCreatePayload(storage, 'u1', 'd-bad-user');
    (crossUserPayload.views.front as { blobPathname: string }).blobPathname = 'users/u2/stolen.jpg';
    await expect(svc.createForUser('u1', crossUserPayload as never)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const traversalPayload = await buildCreatePayload(storage, 'u1', 'd-bad-trav');
    (traversalPayload.views.back as { blobPathname: string }).blobPathname =
      'users/u1/../u2/secret.jpg';
    await expect(svc.createAssessment('u1', traversalPayload as never)).rejects.toThrow(
      /forbidden|invalid blob/i,
    );

    // PATCH manual overrides: wholesale per-view replace, omitted views untouched, {} resets cleanly
    const frontShoulderOverride = {
      11: {
        x: a1.views.front.autoLandmarks[11].x,
        y: a1.views.front.autoLandmarks[11].y + 0.01,
      },
    };
    const leftEarOverride = {
      7: {
        x: a1.views.left_side.autoLandmarks[11].x,
        y: a1.views.left_side.autoLandmarks[7].y,
      },
    };
    const patched = await svc.updateForUser('u1', a1.id, {
      label: 'Baseline Edited',
      manualOverridesByView: {
        front: frontShoulderOverride,
        left_side: leftEarOverride,
      },
    });
    expect(patched?.label).toBe('Baseline Edited');
    expect(patched?.views.left_side.blobPathname).toBe(a1.views.left_side.blobPathname);
    expect(patched?.overallScore).not.toBe(a1.overallScore);
    expect(patched?.views.front.manualOverrides).toEqual(frontShoulderOverride);

    // Resetting ONLY left_side via { left_side: {} } leaves front overrides intact
    const resetLeft = await svc.patchAssessment('u1', a1.id, {
      manualOverridesByView: { left_side: {} },
    });
    expect(resetLeft?.views.left_side.manualOverrides).toEqual({});
    expect(resetLeft?.views.front.manualOverrides).toEqual(frontShoulderOverride);

    // Resetting front too restores exact original score
    const resetBoth = await svc.updateForUser('u1', a1.id, {
      manualOverridesByView: { front: {} },
    });
    expect(resetBoth?.views.front.manualOverrides).toEqual({});
    expect(resetBoth?.overallScore).toBe(a1.overallScore);

    // Same-origin photo stream + 304 ETag
    const stream1 = await svc.streamPhotoForUser('u1', a1.id, 'front');
    expect(stream1?.status).toBe(200);
    expect(stream1?.etag).toBeTruthy();
    const stream304 = await svc.getPhotoStream('u1', a1.id, 'front', stream1!.etag!);
    expect(stream304?.status).toBe(304);
    expect(await svc.streamPhotoForUser('u2', a1.id, 'front')).toBeNull();

    // Second assessment + list (search, sort, trend ASC) + compare
    const payload2 = await buildCreatePayload(storage, 'u1', 'd2', {
      forwardHeadDeg: 4,
      takenAt: '2026-12-20T10:00:00.000Z',
      label: 'Week 4 Progress',
      notes: 'After daily mobility',
    });
    const a2 = await svc.createForUser('u1', payload2 as never);

    const listAll = await svc.listForUser('u1', { sort: 'date_desc' });
    expect(listAll.total).toBe(2);
    expect(listAll.items.map((i) => i.id)).toEqual([a2.id, a1.id]);
    expect(listAll.trend.map((t) => t.id)).toEqual([a1.id, a2.id]);
    expect(listAll.items[0].frontThumbnailUrl).toBe(`/api/assessments/${a2.id}/photos/front`);

    const listFiltered = await svc.listAssessments('u1', {
      search: 'mobility',
      sort: 'score_desc',
    });
    expect(listFiltered.total).toBe(1);
    expect(listFiltered.items[0].id).toBe(a2.id);
    // Full trend stays complete regardless of search filter
    expect(listFiltered.trend).toHaveLength(2);

    const cmp = await svc.compareForUser('u1', a1.id, a2.id);
    expect(cmp?.comparison.scoreDelta).toBeGreaterThan(0);
    expect(await svc.compareUserAssessments('u2', a1.id, a2.id)).toBeNull();

    // Error classes expose expected status codes
    expect(new ForbiddenError().status).toBe(403);
    expect(new NotFoundError().status).toBe(404);

    // Delete removes DB rows & blobs idempotently even if one blob already vanished
    await storage.deleteMany([a1.views.front.blobPathname]);
    await expect(svc.deleteForUser('u1', a1.id)).resolves.toBe(true);
    await expect(svc.deleteAssessment('u1', a1.id)).resolves.toBe(false);
    expect(await svc.getForUser('u1', a1.id)).toBeNull();
    expect(await storage.getStream(a1.views.back.blobPathname)).toBeNull();
  }, 20_000);

  it('uses direct signed read URLs for photoUrl/frontThumbnailUrl in vercel driver mode while keeping same-origin photoProxyUrl', async () => {
    const { db, close } = await createTestDb();
    closeDb = close;

    const vercelStorage: BlobStorage = {
      driver: 'vercel',
      getSignedReadUrl: vi.fn(
        async (pathname: string) =>
          `https://store.private.blob.vercel-storage.com/${pathname}?sig=test`,
      ),
      getStream: vi.fn(async () => null),
      deleteMany: vi.fn(async () => undefined),
    };

    const svc = createAssessmentsService(db, vercelStorage);
    const now = new Date();
    await db.insert(user).values({
      id: 'u-vercel',
      name: 'V',
      email: 'v@test.com',
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    });

    const quad = makeSyntheticQuad({ forwardHeadDeg: 12 });
    const views = Object.fromEntries(
      (['front', 'left_side', 'right_side', 'back'] as const).map((v) => [
        v,
        {
          ...quad[v],
          blobPathname: `users/u-vercel/assessments/d1/${v}.jpg`,
          blobByteSize: 1024,
          validationWarnings: [],
        },
      ]),
    );

    const created = await svc.createForUser('u-vercel', {
      label: 'Cloud run',
      faceBlurApplied: true,
      views,
    } as never);

    expect(created.views.front.photoUrl).toBe(
      'https://store.private.blob.vercel-storage.com/users/u-vercel/assessments/d1/front.jpg?sig=test',
    );
    expect(created.views.front.photoProxyUrl).toBe(`/api/assessments/${created.id}/photos/front`);

    const listed = await svc.listForUser('u-vercel');
    expect(listed.items[0].frontThumbnailUrl).toBe(
      'https://store.private.blob.vercel-storage.com/users/u-vercel/assessments/d1/front.jpg?sig=test',
    );
  }, 20_000);

  it('HTTP Route Handlers enforce auth (401), UUID/ViewType/Zod validation (400), ownership (403/404), 201 create, and photo caching headers + 304', async () => {
    const { db, close } = await createTestDb();
    closeDb = close;
    const storage = makeTempStorage();
    routeTestState.db = db;
    routeTestState.storage = storage;

    const now = new Date();
    await db.insert(user).values([
      { id: 'u1', name: 'A', email: 'a@test.com', emailVerified: false, createdAt: now, updatedAt: now },
      { id: 'u2', name: 'B', email: 'b@test.com', emailVerified: false, createdAt: now, updatedAt: now },
    ]);

    // 401 when unauthenticated
    routeTestState.sessionUser = null;
    const unauthRes = await listRouteGET(new Request('http://localhost/api/assessments'));
    expect(unauthRes.status).toBe(401);

    // Authenticate as u1
    routeTestState.sessionUser = { id: 'u1', email: 'a@test.com', name: 'A' };

    // 400 on invalid UUID & invalid ViewType
    const badIdRes = await detailRouteGET(new Request('http://localhost/api/assessments/not-uuid'), {
      params: Promise.resolve({ id: 'not-uuid' }),
    });
    expect(badIdRes.status).toBe(400);

    const badViewRes = await photoRouteGET(
      new Request('http://localhost/api/assessments/550e8400-e29b-41d4-a716-446655440000/photos/invalid'),
      {
        params: Promise.resolve({
          id: '550e8400-e29b-41d4-a716-446655440000',
          view: 'invalid',
        }),
      },
    );
    expect(badViewRes.status).toBe(400);

    const badCompareRes = await compareRouteGET(
      new Request('http://localhost/api/assessments/compare?a=bad&b=also-bad'),
    );
    expect(badCompareRes.status).toBe(400);

    // POST /api/assessments -> 201 { id, assessment }
    const p1 = await buildCreatePayload(storage, 'u1', 'http-d1', { forwardHeadDeg: 18 });
    const createRes = await createRoutePOST(
      new Request('http://localhost/api/assessments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(p1),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { id: string; assessment: { id: string; overallScore: number } };
    expect(createdJson.id).toBe(createdJson.assessment.id);
    expect(createdJson.assessment.overallScore).toBeLessThan(100);

    // 403 on cross-user blobPathname via HTTP POST
    const badBlobPayload = await buildCreatePayload(storage, 'u1', 'http-bad-blob');
    (badBlobPayload.views.front as { blobPathname: string }).blobPathname = 'users/u2/x.jpg';
    const forbiddenRes = await createRoutePOST(
      new Request('http://localhost/api/assessments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(badBlobPayload),
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    // GET /api/assessments/[id]/photos/[view] -> 200 with headers, then 304 on If-None-Match
    const photoRes = await photoRouteGET(
      new Request(`http://localhost/api/assessments/${createdJson.id}/photos/front`),
      { params: Promise.resolve({ id: createdJson.id, view: 'front' }) },
    );
    expect(photoRes.status).toBe(200);
    expect(photoRes.headers.get('content-type')).toBe('image/jpeg');
    expect(photoRes.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(photoRes.headers.get('x-content-type-options')).toBe('nosniff');
    const etag = photoRes.headers.get('etag');
    expect(etag).toBeTruthy();
    const bodyBytes = new Uint8Array(await photoRes.arrayBuffer());
    expect(Array.from(bodyBytes)).toEqual([0xff, 0xd8, 0xff, 0xd9]);

    const notModifiedRes = await photoRouteGET(
      new Request(`http://localhost/api/assessments/${createdJson.id}/photos/front`, {
        headers: { 'if-none-match': etag! },
      }),
      { params: Promise.resolve({ id: createdJson.id, view: 'front' }) },
    );
    expect(notModifiedRes.status).toBe(304);
    expect(notModifiedRes.headers.get('etag')).toBe(etag);
    expect(notModifiedRes.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(notModifiedRes.headers.get('x-content-type-options')).toBe('nosniff');

    // Cross-user GET / PATCH / DELETE / Photo returns 404
    routeTestState.sessionUser = { id: 'u2', email: 'b@test.com', name: 'B' };
    const crossGet = await detailRouteGET(
      new Request(`http://localhost/api/assessments/${createdJson.id}`),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(crossGet.status).toBe(404);
    const crossPhoto = await photoRouteGET(
      new Request(`http://localhost/api/assessments/${createdJson.id}/photos/front`),
      { params: Promise.resolve({ id: createdJson.id, view: 'front' }) },
    );
    expect(crossPhoto.status).toBe(404);

    // Switch back to u1, create second assessment, compare, patch, delete
    routeTestState.sessionUser = { id: 'u1', email: 'a@test.com', name: 'A' };
    const p2 = await buildCreatePayload(storage, 'u1', 'http-d2', { forwardHeadDeg: 4 });
    const createRes2 = await createRoutePOST(
      new Request('http://localhost/api/assessments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(p2),
      }),
    );
    expect(createRes2.status).toBe(201);
    const createdJson2 = (await createRes2.json()) as { id: string };

    const cmpRes = await compareRouteGET(
      new Request(
        `http://localhost/api/assessments/compare?a=${createdJson.id}&b=${createdJson2.id}`,
      ),
    );
    expect(cmpRes.status).toBe(200);
    const cmpJson = (await cmpRes.json()) as { comparison: { scoreDelta: number } };
    expect(cmpJson.comparison.scoreDelta).toBeGreaterThan(0);

    const patchRes = await detailRoutePATCH(
      new Request(`http://localhost/api/assessments/${createdJson.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ label: 'Updated HTTP Label' }),
      }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedJson = (await patchRes.json()) as { label: string };
    expect(patchedJson.label).toBe('Updated HTTP Label');

    const delRes = await detailRouteDELETE(
      new Request(`http://localhost/api/assessments/${createdJson.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: createdJson.id });

    const getAfterDel = await detailRouteGET(
      new Request(`http://localhost/api/assessments/${createdJson.id}`),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(getAfterDel.status).toBe(404);
  }, 20_000);
});
