import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, resetDbForTest, type AppDatabase } from '@/db';
import { createAuth, getMcpResourceUrl, MCP_SCOPES } from '@/lib/auth';
import { createAssessmentsService } from '@/lib/api/assessments-service';
import { LocalFsBlobStorage } from '@/lib/storage/local-fs-blob';
import { makeSyntheticQuad } from '@/lib/posture/__tests__/fixtures';
import { createPostureMcpRouteHandler } from '@/lib/mcp/handler';
import { createSlidingWindowRateLimiter } from '@/lib/mcp/rate-limit';
import {
  listConnectedAgentsForUser,
  revokeConnectedAgentForUser,
} from '@/lib/mcp/scopes';

const BASE_URL = 'http://localhost:3000';
const RESOURCE_URL = `${BASE_URL}/api/mcp`;

function generatePkce(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function extractCookies(response: Response): string {
  const raw =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter((v): v is string => Boolean(v));
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function seedAssessment(
  db: AppDatabase,
  storage: LocalFsBlobStorage,
  userId: string,
  opts: { label: string; takenAt: string; forwardHeadDeg?: number },
) {
  const quad = makeSyntheticQuad({ forwardHeadDeg: opts.forwardHeadDeg ?? 0 });
  const draft = crypto.randomUUID();
  const views = {} as Record<
    'front' | 'left_side' | 'right_side' | 'back',
    {
      view: 'front' | 'left_side' | 'right_side' | 'back';
      blobPathname: string;
      blobByteSize: number;
      imageWidth: number;
      imageHeight: number;
      flippedHorizontal: boolean;
      autoLandmarks: typeof quad.front.autoLandmarks;
      worldLandmarks: typeof quad.front.worldLandmarks;
      manualOverrides: Record<string, never>;
      faceBlurBox: null;
      validationWarnings: string[];
    }
  >;
  for (const v of ['front', 'left_side', 'right_side', 'back'] as const) {
    const pathname = `users/${userId}/drafts/${draft}/${v}.jpg`;
    await storage.putLocal(pathname, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    views[v] = {
      view: v,
      blobPathname: pathname,
      blobByteSize: 4,
      imageWidth: quad[v].imageWidth,
      imageHeight: quad[v].imageHeight,
      flippedHorizontal: false,
      autoLandmarks: quad[v].autoLandmarks,
      worldLandmarks: quad[v].worldLandmarks,
      manualOverrides: {},
      faceBlurBox: null,
      validationWarnings: [],
    };
  }

  const service = createAssessmentsService(db, storage);
  return service.createForUser(userId, {
    label: opts.label,
    takenAt: opts.takenAt,
    views,
  });
}

async function signUpAndGetSessionCookie(
  auth: ReturnType<typeof createAuth>,
  name: string,
  email: string,
  password = 'Password123!',
): Promise<{ userId: string; cookie: string }> {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    }),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { user: { id: string } };
  const cookie = extractCookies(res);
  expect(cookie).toBeTruthy();
  return { userId: body.user.id, cookie };
}

async function registerPublicMcpClient(
  auth: ReturnType<typeof createAuth>,
  clientName = 'Muse AI Test Agent',
): Promise<{ clientId: string; redirectUri: string }> {
  const redirectUri = 'http://127.0.0.1:45678/callback';
  const dcrRes = await auth.handler(
    new Request(`${BASE_URL}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      }),
    }),
  );
  expect(dcrRes.status).toBe(201);
  const client = (await dcrRes.json()) as { client_id: string };
  return { clientId: client.client_id, redirectUri };
}

async function runOAuthPkceFlow(
  auth: ReturnType<typeof createAuth>,
  opts: {
    clientId: string;
    redirectUri: string;
    sessionCookie: string;
    requestedScope: string;
    approve: boolean;
    approvedScope?: string;
  },
): Promise<{
  redirectUrl: URL;
  accessToken?: string;
  refreshToken?: string;
  scope?: string;
}> {
  const { verifier, challenge } = generatePkce();
  const state = crypto.randomBytes(8).toString('hex');

  const authorizeUrl = new URL(`${BASE_URL}/api/auth/oauth2/authorize`);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', opts.clientId);
  authorizeUrl.searchParams.set('redirect_uri', opts.redirectUri);
  authorizeUrl.searchParams.set('scope', opts.requestedScope);
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('code_challenge', challenge);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');
  authorizeUrl.searchParams.set('resource', RESOURCE_URL);

  const authzRes = await auth.handler(
    new Request(authorizeUrl.toString(), {
      method: 'GET',
      headers: { cookie: opts.sessionCookie },
    }),
  );
  expect(authzRes.status).toBe(302);
  const location = authzRes.headers.get('location');
  expect(location).toBeTruthy();

  const consentRedirect = new URL(location!, BASE_URL);
  expect(consentRedirect.pathname).toBe('/oauth/consent');
  const oauthQuery = consentRedirect.search.replace(/^\?/, '');

  const consentRes = await auth.handler(
    new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: opts.sessionCookie,
      },
      body: JSON.stringify(
        opts.approve
          ? {
              accept: true,
              scope: opts.approvedScope ?? opts.requestedScope,
              oauth_query: oauthQuery,
            }
          : {
              accept: false,
              oauth_query: oauthQuery,
            },
      ),
    }),
  );
  expect(consentRes.status).toBe(200);
  const consentBody = (await consentRes.json()) as { redirect: boolean; url: string };
  expect(consentBody.redirect).toBe(true);
  const callbackUrl = new URL(consentBody.url);

  if (!opts.approve) {
    return { redirectUrl: callbackUrl };
  }

  const code = callbackUrl.searchParams.get('code');
  expect(code).toBeTruthy();
  expect(callbackUrl.searchParams.get('state')).toBe(state);

  const tokenParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code: code!,
    redirect_uri: opts.redirectUri,
    client_id: opts.clientId,
    code_verifier: verifier,
    resource: RESOURCE_URL,
  });

  const tokenRes = await auth.handler(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    }),
  );
  expect(tokenRes.status).toBe(200);
  const tokenJson = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    scope?: string;
  };
  return {
    redirectUrl: callbackUrl,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    scope: tokenJson.scope,
  };
}

async function parseMcpJsonRpcResponse(res: Response): Promise<Record<string, unknown>> {
  const ct = res.headers.get('content-type') || '';
  const text = await res.text();
  if (ct.includes('text/event-stream')) {
    const dataLines = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
      .filter(Boolean);
    expect(dataLines.length).toBeGreaterThan(0);
    return JSON.parse(dataLines[dataLines.length - 1]) as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

async function callMcpTool(
  mcpHandler: (request: Request) => Promise<Response>,
  token: string | null,
  toolName: string,
  args: Record<string, unknown> = {},
): Promise<{ status: number; headers: Headers; rpc: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const res = await mcpHandler(
    new Request(RESOURCE_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    }),
  );
  const rpc = await parseMcpJsonRpcResponse(res);
  return { status: res.status, headers: res.headers, rpc };
}

describe('Better Auth MCP OAuth 2.1 + Read-Only Posture MCP Server', () => {
  let closeDb: (() => Promise<void>) | undefined;
  let tmpBlobDir: string | undefined;

  afterEach(async () => {
    await closeDb?.();
    closeDb = undefined;
    await resetDbForTest();
    if (tmpBlobDir) {
      fs.rmSync(tmpBlobDir, { recursive: true, force: true });
      tmpBlobDir = undefined;
    }
  });

  it('exposes RFC 9728 protected resource metadata, RFC 8414 auth server metadata, and dynamic client registration', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    const auth = createAuth(ctx.db, { useNextCookies: false });

    const resourceUrl = getMcpResourceUrl(BASE_URL);
    expect(resourceUrl).toBe(RESOURCE_URL);
    expect(MCP_SCOPES).toContain('posture:read');
    expect(MCP_SCOPES).toContain('posture:photos');

    const prmRes = await auth.handler(
      new Request(`${BASE_URL}/.well-known/oauth-protected-resource`),
    );
    expect(prmRes.status).toBe(200);
    const prm = (await prmRes.json()) as {
      resource: string;
      authorization_servers: string[];
      scopes_supported?: string[];
    };
    expect(prm.resource).toBe(RESOURCE_URL);
    expect(prm.authorization_servers).toEqual([`${BASE_URL}/api/auth`]);
    expect(prm.scopes_supported).toContain('posture:read');
    expect(prm.scopes_supported).toContain('posture:photos');

    const prmPathRes = await auth.handler(
      new Request(`${BASE_URL}/.well-known/oauth-protected-resource/api/mcp`),
    );
    expect(prmPathRes.status).toBe(200);

    const asRes = await auth.handler(
      new Request(`${BASE_URL}/api/auth/.well-known/oauth-authorization-server`),
    );
    expect(asRes.status).toBe(200);
    const asMeta = (await asRes.json()) as {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint?: string;
      client_id_metadata_document_supported?: boolean;
      scopes_supported?: string[];
    };
    expect(asMeta.issuer).toBe(`${BASE_URL}/api/auth`);
    expect(asMeta.authorization_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/authorize`);
    expect(asMeta.token_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/token`);
    expect(asMeta.registration_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/register`);
    expect(asMeta.client_id_metadata_document_supported).toBe(true);
    expect(asMeta.scopes_supported).toContain('posture:read');
    expect(asMeta.scopes_supported).toContain('posture:photos');

    const { clientId } = await registerPublicMcpClient(auth);
    expect(clientId).toBeTruthy();
  }, 25_000);

  it('rejects unauthenticated and invalid bearer requests with 401 RFC 9728 challenge', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    tmpBlobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-blob-'));
    const storage = new LocalFsBlobStorage(tmpBlobDir);
    const auth = createAuth(ctx.db, { useNextCookies: false });
    const mcpHandler = createPostureMcpRouteHandler({
      auth,
      db: ctx.db,
      storage,
      resource: RESOURCE_URL,
    });

    const unauth = await callMcpTool(mcpHandler, null, 'list_assessments');
    expect(unauth.status).toBe(401);
    const wwwAuth = unauth.headers.get('www-authenticate') || '';
    expect(wwwAuth).toContain('Bearer');
    expect(wwwAuth).toContain('resource_metadata=');
    expect(wwwAuth).toContain('posture:read');

    const bogus = await callMcpTool(mcpHandler, 'not-a-valid-jwt', 'list_assessments');
    expect(bogus.status).toBe(401);
  }, 25_000);

  it('runs full OAuth PKCE + consent, calls all 4 tools, enforces cross-user isolation, strips photos without posture:photos, logs safely, rate-limits, and revokes immediately', async () => {
    const ctx = await createTestDb();
    closeDb = ctx.close;
    tmpBlobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-blob-'));
    const storage = new LocalFsBlobStorage(tmpBlobDir);
    const auth = createAuth(ctx.db, { useNextCookies: false });

    const userA = await signUpAndGetSessionCookie(auth, 'Alice', 'alice@example.com');
    const userB = await signUpAndGetSessionCookie(auth, 'Bob', 'bob@example.com');

    const a1 = await seedAssessment(ctx.db, storage, userA.userId, {
      label: 'Baseline Scan',
      takenAt: '2026-10-01T10:00:00Z',
      forwardHeadDeg: 14,
    });
    const a2 = await seedAssessment(ctx.db, storage, userA.userId, {
      label: 'Follow-up Scan',
      takenAt: '2026-11-15T10:00:00Z',
      forwardHeadDeg: 4,
    });
    const b1 = await seedAssessment(ctx.db, storage, userB.userId, {
      label: 'Bob Private Scan',
      takenAt: '2026-11-20T10:00:00Z',
      forwardHeadDeg: 12,
    });

    const { clientId, redirectUri } = await registerPublicMcpClient(auth, 'Muse AI');

    // 1) Consent deny returns access_denied and creates no connected agent
    const denied = await runOAuthPkceFlow(auth, {
      clientId,
      redirectUri,
      sessionCookie: userA.cookie,
      requestedScope: 'posture:read posture:photos',
      approve: false,
    });
    expect(denied.redirectUrl.searchParams.get('error')).toBe('access_denied');
    expect(await listConnectedAgentsForUser(ctx.db, userA.userId)).toHaveLength(0);

    // 2) Consent approve posture:read ONLY (photos unchecked!)
    const approvedReadOnly = await runOAuthPkceFlow(auth, {
      clientId,
      redirectUri,
      sessionCookie: userA.cookie,
      requestedScope: 'posture:read posture:photos offline_access',
      approve: true,
      approvedScope: 'posture:read offline_access',
    });
    const tokenReadOnly = approvedReadOnly.accessToken!;
    expect(tokenReadOnly).toBeTruthy();

    const loggedCalls: Array<{ userId: string; tool: string; timestamp: string }> = [];
    const rateLimiter = createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 });
    const mcpHandler = createPostureMcpRouteHandler({
      auth,
      db: ctx.db,
      storage,
      resource: RESOURCE_URL,
      rateLimiter,
      logToolCall: (entry) => loggedCalls.push(entry),
    });

    // 3) list_assessments returns only Alice's 2 assessments, no photo URLs
    const listRes = await callMcpTool(mcpHandler, tokenReadOnly, 'list_assessments', {
      limit: 10,
      from: '2026-09-01T00:00:00Z',
      to: '2026-12-01T00:00:00Z',
    });
    expect(listRes.status).toBe(200);
    const listText = (
      (listRes.rpc.result as { content: Array<{ text: string }> }).content[0].text
    );
    const listPayload = JSON.parse(listText) as {
      assessments: Array<Record<string, unknown>>;
      total: number;
    };
    expect(listPayload.total).toBe(2);
    expect(listPayload.assessments.map((x) => x.id)).toEqual([a2.id, a1.id]);
    expect(listText).not.toContain('frontThumbnailUrl');
    expect(listText).not.toContain('photoUrl');
    expect(listText).not.toContain(b1.id);

    // 4) get_assessment returns 10 deviations, strips photos/landmarks/overlays
    const detailRes = await callMcpTool(mcpHandler, tokenReadOnly, 'get_assessment', { id: a1.id });
    expect(detailRes.status).toBe(200);
    const detailText = (
      (detailRes.rpc.result as { content: Array<{ text: string }> }).content[0].text
    );
    const detailPayload = JSON.parse(detailText) as {
      id: string;
      deviations: Array<Record<string, unknown>>;
      views?: unknown;
    };
    expect(detailPayload.id).toBe(a1.id);
    expect(detailPayload.deviations).toHaveLength(10);
    expect(detailPayload.views).toBeUndefined();
    expect(detailText).not.toContain('photoUrl');
    expect(detailText).not.toContain('autoLandmarks');
    expect(detailText).not.toContain('worldLandmarks');
    expect(detailText).not.toContain('blobPathname');
    expect(detailText).not.toContain('"overlays"');

    // 5) Cross-user isolation: Alice guessing Bob's UUID gets not-found
    const crossUserRes = await callMcpTool(mcpHandler, tokenReadOnly, 'get_assessment', {
      id: b1.id,
    });
    expect(crossUserRes.status).toBe(200);
    expect((crossUserRes.rpc.result as { isError?: boolean }).isError).toBe(true);

    // 6) compare_assessments works for Alice's scans, strips photos, and blocks Bob's UUID
    const cmpRes = await callMcpTool(mcpHandler, tokenReadOnly, 'compare_assessments', {
      a: a1.id,
      b: a2.id,
    });
    expect(cmpRes.status).toBe(200);
    const cmpText = (
      (cmpRes.rpc.result as { content: Array<{ text: string }> }).content[0].text
    );
    const cmpPayload = JSON.parse(cmpText) as {
      comparison: { scoreDelta: number; deviations: unknown[] };
    };
    expect(typeof cmpPayload.comparison.scoreDelta).toBe('number');
    expect(cmpPayload.comparison.deviations).toHaveLength(10);
    expect(cmpText).not.toContain('photoUrl');
    expect(cmpText).not.toContain('autoLandmarks');

    const crossCmpRes = await callMcpTool(mcpHandler, tokenReadOnly, 'compare_assessments', {
      a: a1.id,
      b: b1.id,
    });
    expect((crossCmpRes.rpc.result as { isError?: boolean }).isError).toBe(true);

    // 7) get_score_trend returns oldest-first score series + per-deviation severity series, no photos
    const trendRes = await callMcpTool(mcpHandler, tokenReadOnly, 'get_score_trend', {});
    expect(trendRes.status).toBe(200);
    const trendText = (
      (trendRes.rpc.result as { content: Array<{ text: string }> }).content[0].text
    );
    const trendPayload = JSON.parse(trendText) as {
      points: Array<{ id: string; overallScore: number; takenAt: string }>;
      perDeviationSeries: Record<string, Array<{ assessmentId: string; severity: string }>>;
    };
    expect(trendPayload.points.map((p) => p.id)).toEqual([a1.id, a2.id]);
    expect(Object.keys(trendPayload.perDeviationSeries)).toHaveLength(10);
    expect(trendPayload.perDeviationSeries.forward_head).toHaveLength(2);
    expect(trendText).not.toContain('photoUrl');
    expect(trendText).not.toContain('autoLandmarks');

    // 8) Structured tool-call logs contain userId, tool, timestamp only
    expect(loggedCalls.length).toBeGreaterThanOrEqual(4);
    for (const log of loggedCalls) {
      expect(log.userId).toBe(userA.userId);
      expect(typeof log.tool).toBe('string');
      expect(typeof log.timestamp).toBe('string');
      expect(Object.keys(log).sort()).toEqual(['timestamp', 'tool', 'userId']);
    }

    // 9) MCP bearer token cannot authenticate against cookie session API
    const sessionCheck = await auth.api.getSession({
      headers: new Headers({ authorization: `Bearer ${tokenReadOnly}` }),
    });
    expect(sessionCheck).toBeNull();

    // 10) Token with posture:photos explicitly approved DOES include photoUrl & landmarks
    const { clientId: photoClientId, redirectUri: photoRedirect } = await registerPublicMcpClient(
      auth,
      'Photo Enabled Agent',
    );
    const approvedWithPhotos = await runOAuthPkceFlow(auth, {
      clientId: photoClientId,
      redirectUri: photoRedirect,
      sessionCookie: userA.cookie,
      requestedScope: 'posture:read posture:photos',
      approve: true,
      approvedScope: 'posture:read posture:photos',
    });
    const detailWithPhotosRes = await callMcpTool(
      mcpHandler,
      approvedWithPhotos.accessToken!,
      'get_assessment',
      { id: a1.id },
    );
    expect(detailWithPhotosRes.status).toBe(200);
    const detailWithPhotosText = (
      (detailWithPhotosRes.rpc.result as { content: Array<{ text: string }> }).content[0].text
    );
    const detailWithPhotosPayload = JSON.parse(detailWithPhotosText) as {
      views: Record<string, { photoUrl: string; autoLandmarks: unknown[] }>;
    };
    expect(detailWithPhotosPayload.views.front.photoUrl).toContain(`/api/assessments/${a1.id}/photos/front`);
    expect(detailWithPhotosPayload.views.front.autoLandmarks).toHaveLength(33);

    // 11) Revoking connected agent in settings IMMEDIATELY invalidates its active JWT
    const agentsBefore = await listConnectedAgentsForUser(ctx.db, userA.userId);
    const museAgent = agentsBefore.find((a) => a.clientId === clientId);
    expect(museAgent).toBeDefined();
    expect(museAgent!.clientName).toBe('Muse AI');

    const revoked = await revokeConnectedAgentForUser(ctx.db, userA.userId, museAgent!.consentId);
    expect(revoked).toBe(true);

    const afterRevoke = await callMcpTool(mcpHandler, tokenReadOnly, 'list_assessments');
    expect(afterRevoke.status).toBe(401);

    // 12) Rate limit returns 429 + Retry-After when exceeded
    const tightLimiter = createSlidingWindowRateLimiter({ maxRequests: 1, windowMs: 60_000 });
    const limitedHandler = createPostureMcpRouteHandler({
      auth,
      db: ctx.db,
      storage,
      resource: RESOURCE_URL,
      rateLimiter: tightLimiter,
    });
    const first = await callMcpTool(
      limitedHandler,
      approvedWithPhotos.accessToken!,
      'list_assessments',
    );
    expect(first.status).toBe(200);
    const second = await callMcpTool(
      limitedHandler,
      approvedWithPhotos.accessToken!,
      'list_assessments',
    );
    expect(second.status).toBe(429);
    expect(Number(second.headers.get('retry-after'))).toBeGreaterThan(0);
  }, 30_000);
});
