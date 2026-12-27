import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  validateUserBlobPathname,
  getBlobStorage,
  resetBlobStorageForTest,
} from '../blob-storage';
import { LocalFsBlobStorage } from '../local-fs-blob';
import { VercelBlobStorage } from '../vercel-blob';
import { uploadPhotoBlob, resetUploadDriverCacheForTest } from '../client-upload';

vi.mock('@vercel/blob', () => {
  class MockBlobNotFoundError extends Error {
    constructor() {
      super('Blob not found');
      this.name = 'BlobNotFoundError';
    }
  }
  return {
    BlobNotFoundError: MockBlobNotFoundError,
    issueSignedToken: vi.fn().mockResolvedValue({
      delegationToken: 'del-tok',
      clientSigningToken: 'sec-tok',
      validUntil: Date.now() + 3600_000,
    }),
    presignUrl: vi.fn().mockResolvedValue({
      presignedUrl: 'https://s.private.blob.vercel-storage.com/users/u1/a.jpg?sig=1',
    }),
    get: vi.fn(),
    del: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@vercel/blob/client', () => ({
  uploadPresigned: vi.fn(),
  handleUploadPresigned: vi.fn(),
}));

describe('BlobStorage abstraction', () => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    resetBlobStorageForTest();
    resetUploadDriverCacheForTest();
  });

  afterEach(() => {
    resetBlobStorageForTest();
    resetUploadDriverCacheForTest();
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

  it('validates user-scoped JPEG pathnames and rejects cross-user, traversal, non-JPEG, and malformed paths', () => {
    expect(validateUserBlobPathname('u1', 'users/u1/drafts/d1/front-abc.jpg')).toBe(true);
    expect(validateUserBlobPathname('u1', 'users/u2/drafts/d1/front.jpg')).toBe(false);
    expect(validateUserBlobPathname('u1', 'users/u1/../../etc/passwd.jpg')).toBe(false);
    expect(validateUserBlobPathname('u1', 'users/u1/photo.png')).toBe(false);
    expect(validateUserBlobPathname('u1', '/users/u1/photo.jpg')).toBe(false);
    expect(validateUserBlobPathname('u1', 'users/u1/photo\0.jpg')).toBe(false);
    expect(validateUserBlobPathname('u.1', 'users/uX1/photo.jpg')).toBe(false);
    expect(validateUserBlobPathname('u.1', 'users/u.1/photo.jpg')).toBe(true);
  });

  it('LocalFsBlobStorage writes, streams with ETag/304, blocks traversal, and deletes idempotently', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-blobs-'));
    try {
      const store = new LocalFsBlobStorage(dir);
      expect(store.driver).toBe('local');
      await store.putLocal('users/u1/test.jpg', new Uint8Array([0xff, 0xd8, 0xff]));

      const first = await store.getStream('users/u1/test.jpg');
      expect(first?.status).toBe(200);
      expect(first?.contentType).toBe('image/jpeg');
      expect(first?.etag).toBeTruthy();
      expect(first?.stream).not.toBeNull();

      const cached = await store.getStream('users/u1/test.jpg', first!.etag!);
      expect(cached?.status).toBe(304);
      expect(cached?.stream).toBeNull();

      await expect(
        store.putLocal('../outside.jpg', new Uint8Array([0xff, 0xd8, 0xff])),
      ).rejects.toThrow();

      await store.deleteMany(['users/u1/test.jpg', 'users/u1/already-gone.jpg']);
      expect(await store.getStream('users/u1/test.jpg')).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('VercelBlobStorage caches issueSignedToken across multiple presignUrl calls and handles getStream/deleteMany', async () => {
    const { issueSignedToken, presignUrl, get, del, BlobNotFoundError } = await import('@vercel/blob');
    const store = new VercelBlobStorage();
    expect(store.driver).toBe('vercel');

    const url1 = await store.getSignedReadUrl('users/u1/front.jpg', 600);
    const url2 = await store.getSignedReadUrl('users/u1/back.jpg', 600);
    expect(url1).toContain('private.blob.vercel-storage.com');
    expect(url2).toContain('private.blob.vercel-storage.com');
    expect(issueSignedToken).toHaveBeenCalledTimes(1);
    expect(presignUrl).toHaveBeenCalledTimes(2);

    vi.mocked(get).mockResolvedValueOnce({
      statusCode: 304,
      stream: null,
      headers: new Headers(),
      blob: {
        url: 'https://s.private.blob.vercel-storage.com/users/u1/front.jpg',
        downloadUrl: 'https://s.private.blob.vercel-storage.com/users/u1/front.jpg?download=1',
        pathname: 'users/u1/front.jpg',
        contentDisposition: 'inline',
        cacheControl: 'private',
        uploadedAt: new Date(),
        etag: '"abc"',
        contentType: null,
        size: null,
      },
    });
    const res304 = await store.getStream('users/u1/front.jpg', '"abc"');
    expect(res304).toEqual({
      status: 304,
      stream: null,
      contentType: 'image/jpeg',
      etag: '"abc"',
    });

    vi.mocked(del).mockRejectedValueOnce(new BlobNotFoundError());
    await expect(store.deleteMany(['users/u1/missing.jpg'])).resolves.toBeUndefined();
  });

  it('selects LocalFsBlobStorage or VercelBlobStorage based on env vars', () => {
    setEnv('STORAGE_DRIVER', undefined);
    setEnv('BLOB_STORE_ID', undefined);
    setEnv('BLOB_READ_WRITE_TOKEN', undefined);
    expect(getBlobStorage().driver).toBe('local');

    resetBlobStorageForTest();
    setEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_test');
    expect(getBlobStorage().driver).toBe('vercel');

    resetBlobStorageForTest();
    setEnv('STORAGE_DRIVER', 'local');
    expect(getBlobStorage().driver).toBe('local');
  });

  it('uploadPhotoBlob uses PUT /api/uploads/local in local mode and preserves res.pathname in vercel mode', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Local mode
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ driver: 'local' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ pathname: 'users/u1/drafts/d1/front.jpg', byteSize: 3 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const jpegBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    const localRes = await uploadPhotoBlob(jpegBlob, 'users/u1/drafts/d1/front.jpg');
    expect(localRes).toEqual({ pathname: 'users/u1/drafts/d1/front.jpg', byteSize: 3 });

    // Vercel mode (preserves server-returned pathname with random suffix)
    resetUploadDriverCacheForTest();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ driver: 'vercel' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const { uploadPresigned } = await import('@vercel/blob/client');
    vi.mocked(uploadPresigned).mockResolvedValueOnce({
      url: 'https://s.private.blob.vercel-storage.com/users/u1/drafts/d1/front-xyz99.jpg',
      downloadUrl: 'https://s.private.blob.vercel-storage.com/users/u1/drafts/d1/front-xyz99.jpg?download=1',
      pathname: 'users/u1/drafts/d1/front-xyz99.jpg',
      contentType: 'image/jpeg',
      contentDisposition: 'inline',
      etag: '"etag1"',
    });

    const vercelRes = await uploadPhotoBlob(jpegBlob, 'users/u1/drafts/d1/front.jpg');
    expect(vercelRes).toEqual({
      pathname: 'users/u1/drafts/d1/front-xyz99.jpg',
      byteSize: 3,
    });
  });

  it('handles GET/POST /api/uploads/presign and PUT /api/uploads/local with auth, MIME, size, and pathname checks', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'route-blobs-'));
    try {
      setEnv('STORAGE_DRIVER', 'local');
      setEnv('LOCAL_BLOB_DIR', dir);
      resetBlobStorageForTest();

      const sessionMod = await import('../../session');
      const requireSessionSpy = vi
        .spyOn(sessionMod, 'requireSession')
        .mockResolvedValue({ id: 'u1', email: 'u1@example.com', name: 'U1' });

      const presignRoute = await import('../../../app/api/uploads/presign/route');
      const localRoute = await import('../../../app/api/uploads/local/route');

      // GET /api/uploads/presign returns active driver
      const getRes = await presignRoute.GET(new Request('http://localhost:3000/api/uploads/presign'));
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({ driver: 'local' });

      // POST /api/uploads/presign returns 404 in local mode
      const postLocalRes = await presignRoute.POST(
        new Request('http://localhost:3000/api/uploads/presign', { method: 'POST', body: '{}' }),
      );
      expect(postLocalRes.status).toBe(404);

      // PUT /api/uploads/local rejects cross-user pathname (403)
      const crossUserRes = await localRoute.PUT(
        new Request('http://localhost:3000/api/uploads/local?pathname=users/u2/front.jpg', {
          method: 'PUT',
          headers: { 'content-type': 'image/jpeg' },
          body: new Uint8Array([0xff, 0xd8, 0xff]),
        }),
      );
      expect(crossUserRes.status).toBe(403);

      // PUT /api/uploads/local rejects non-JPEG MIME (415)
      const badMimeRes = await localRoute.PUT(
        new Request('http://localhost:3000/api/uploads/local?pathname=users/u1/front.jpg', {
          method: 'PUT',
          headers: { 'content-type': 'image/png' },
          body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        }),
      );
      expect(badMimeRes.status).toBe(415);

      // PUT /api/uploads/local accepts valid user-scoped JPEG (200)
      const okRes = await localRoute.PUT(
        new Request('http://localhost:3000/api/uploads/local?pathname=users/u1/drafts/d1/front.jpg', {
          method: 'PUT',
          headers: { 'content-type': 'image/jpeg' },
          body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
        }),
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({
        pathname: 'users/u1/drafts/d1/front.jpg',
        byteSize: 4,
      });

      // Unauthenticated request returns 401
      requireSessionSpy.mockRejectedValueOnce(new sessionMod.UnauthorizedError());
      const unauthRes = await presignRoute.GET(
        new Request('http://localhost:3000/api/uploads/presign'),
      );
      expect(unauthRes.status).toBe(401);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
