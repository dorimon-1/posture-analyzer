import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { createTestDb } from '../../db/__tests__/test-db';
import { createTestDb as createTestDbFromIndex, getDb, resetDbForTest } from '../../db';
import { assessments, assessmentViews, assessmentDeviations, user } from '../../db/schema';
import { createAuth, getEnabledOAuthProviders } from '../auth';
import { UnauthorizedError } from '../session';
import { proxy } from '../../proxy';

describe('Drizzle schema (PGlite) & Better Auth', () => {
  let closeDb: (() => Promise<void>) | undefined;
  const savedEnv: Record<string, string | undefined> = {};

  function setEnv(key: string, value: string | undefined) {
    if (!(key in savedEnv)) {
      savedEnv[key] = process.env[key];
    }
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  afterEach(async () => {
    await closeDb?.();
    closeDb = undefined;
    await resetDbForTest();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
      delete savedEnv[k];
    }
    vi.restoreAllMocks();
  });

  it('enforces unique (assessmentId, view) and (assessmentId, deviationId) and cascades deletes from assessment to children', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    const now = new Date();
    await ctx.db.insert(user).values({
      id: 'u1',
      name: 'Alex',
      email: 'a@example.com',
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    });
    const [a] = await ctx.db
      .insert(assessments)
      .values({ userId: 'u1', overallScore: 80.5, deviationsCount: 2 })
      .returning();

    await ctx.db.insert(assessmentViews).values({
      assessmentId: a.id,
      view: 'front',
      blobPathname: 'users/u1/front.jpg',
      blobByteSize: 1000,
      imageWidth: 900,
      imageHeight: 1200,
      autoLandmarks: [],
      worldLandmarks: [],
    });

    await expect(
      ctx.db.insert(assessmentViews).values({
        assessmentId: a.id,
        view: 'front',
        blobPathname: 'users/u1/front2.jpg',
        blobByteSize: 1000,
        imageWidth: 900,
        imageHeight: 1200,
        autoLandmarks: [],
        worldLandmarks: [],
      }),
    ).rejects.toThrow();

    await ctx.db.insert(assessmentDeviations).values({
      assessmentId: a.id,
      deviationId: 'forward_head',
      orderIndex: 6,
      title: 'Forward head position',
      severity: 'mild',
      detected: true,
      direction: 'forward',
      metricDeg: 10.5,
      absMetricDeg: 10.5,
      deduction: 2.1,
      findingText: 'Forward head.',
      primaryView: 'left_side',
      overlays: [],
    });

    await expect(
      ctx.db.insert(assessmentDeviations).values({
        assessmentId: a.id,
        deviationId: 'forward_head',
        orderIndex: 6,
        title: 'Forward head position',
        severity: 'mild',
        detected: true,
        direction: 'forward',
        metricDeg: 10.5,
        absMetricDeg: 10.5,
        deduction: 2.1,
        findingText: 'Duplicate.',
        primaryView: 'left_side',
        overlays: [],
      }),
    ).rejects.toThrow();

    await ctx.db.delete(assessments).where(eq(assessments.id, a.id));
    expect(await ctx.db.select().from(assessmentViews)).toHaveLength(0);
    expect(await ctx.db.select().from(assessmentDeviations)).toHaveLength(0);
  }, 20_000);

  it('signs up and signs in with email/password via Better Auth without DATABASE_URL and reads optional OAuth env flags', async () => {
    setEnv('DATABASE_URL', undefined);
    setEnv('GOOGLE_CLIENT_ID', undefined);
    setEnv('GOOGLE_CLIENT_SECRET', undefined);
    setEnv('GITHUB_CLIENT_ID', undefined);
    setEnv('GITHUB_CLIENT_SECRET', undefined);

    const ctx = await createTestDbFromIndex();
    closeDb = ctx.close;
    const auth = createAuth(ctx.db);

    const signUpRes = await auth.api.signUpEmail({
      body: { name: 'Alex', email: 'alex@example.com', password: 'Password123!' },
    });
    expect(signUpRes.user.email).toBe('alex@example.com');

    const signInRes = await auth.api.signInEmail({
      body: { email: 'alex@example.com', password: 'Password123!' },
    });
    expect(signInRes.user.email).toBe('alex@example.com');
    expect(signInRes.token).toBeTruthy();

    expect(getEnabledOAuthProviders()).toEqual({ google: false, github: false });

    setEnv('GOOGLE_CLIENT_ID', 'gid');
    setEnv('GOOGLE_CLIENT_SECRET', 'gsec');
    setEnv('GITHUB_CLIENT_ID', 'ghid');
    setEnv('GITHUB_CLIENT_SECRET', 'ghsec');
    expect(getEnabledOAuthProviders()).toEqual({ google: true, github: true });
  }, 20_000);

  it('supports file-backed PGlite in getDb() when DATABASE_URL starts with pglite:// with automatic DDL initialization', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pglite-dev-'));
    try {
      setEnv('DATABASE_URL', `pglite://${tmpDir}`);
      setEnv('DB_DRIVER', undefined);

      const db = getDb();
      const now = new Date();
      await db.insert(user).values({
        id: 'local-u1',
        name: 'Local User',
        email: 'local@example.com',
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
      });
      const rows = await db.select().from(user).where(eq(user.id, 'local-u1'));
      expect(rows).toHaveLength(1);
      expect(rows[0].email).toBe('local@example.com');
    } finally {
      await resetDbForTest();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);

  it('exposes UnauthorizedError with HTTP 401 and redirects unauthenticated protected routes in proxy.ts', () => {
    const err = new UnauthorizedError();
    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(401);

    const unauthReq = new NextRequest('http://localhost:3000/assessments/new');
    const redirectRes = proxy(unauthReq);
    expect(redirectRes.status).toBe(307);
    expect(redirectRes.headers.get('location')).toContain('/login');

    const authedReq = new NextRequest('http://localhost:3000/assessments/new', {
      headers: { cookie: 'better-auth.session_token=valid-cookie-value' },
    });
    const nextRes = proxy(authedReq);
    expect(nextRes.status).toBe(200);
    expect(nextRes.headers.get('location')).toBeNull();
  });
});
