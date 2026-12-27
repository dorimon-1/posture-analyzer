import {
  BlobNotFoundError,
  del,
  get,
  issueSignedToken,
  presignUrl,
  type IssuedSignedToken,
} from '@vercel/blob';
import type { BlobStorage, BlobStreamResult } from './blob-storage';

const TOKEN_LIFETIME_MS = 55 * 60_000;
const TOKEN_REFRESH_BUFFER_MS = 5 * 60_000;

export class VercelBlobStorage implements BlobStorage {
  readonly driver = 'vercel' as const;
  private cachedReadToken: IssuedSignedToken | null = null;
  private pendingReadToken: Promise<IssuedSignedToken> | null = null;

  private async getReadToken(): Promise<IssuedSignedToken> {
    const now = Date.now();
    if (
      this.cachedReadToken &&
      this.cachedReadToken.validUntil - now > TOKEN_REFRESH_BUFFER_MS
    ) {
      return this.cachedReadToken;
    }

    if (!this.pendingReadToken) {
      this.pendingReadToken = issueSignedToken({
        pathname: '*',
        operations: ['get'],
        validUntil: now + TOKEN_LIFETIME_MS,
      })
        .then((token) => {
          this.cachedReadToken = token;
          return token;
        })
        .finally(() => {
          this.pendingReadToken = null;
        });
    }

    return this.pendingReadToken;
  }

  async getSignedReadUrl(pathname: string, ttlSeconds = 600): Promise<string> {
    const token = await this.getReadToken();
    const requestedUntil = Date.now() + ttlSeconds * 1000;
    const validUntil = Math.min(token.validUntil, requestedUntil);
    const { presignedUrl } = await presignUrl(token, {
      operation: 'get',
      pathname,
      access: 'private',
      validUntil,
    });
    return presignedUrl;
  }

  async getStream(pathname: string, ifNoneMatch?: string): Promise<BlobStreamResult | null> {
    const result = await get(pathname, {
      access: 'private',
      ifNoneMatch,
    });
    if (!result) {
      return null;
    }

    if (result.statusCode === 304) {
      return {
        status: 304,
        stream: null,
        contentType: 'image/jpeg',
        etag: result.blob.etag ?? null,
      };
    }

    return {
      status: 200,
      stream: result.stream,
      contentType: result.blob.contentType || 'image/jpeg',
      etag: result.blob.etag ?? null,
    };
  }

  async deleteMany(pathnames: string[]): Promise<void> {
    if (pathnames.length === 0) {
      return;
    }
    try {
      await del(pathnames);
    } catch (err) {
      if (err instanceof BlobNotFoundError) {
        return;
      }
      throw err;
    }
  }
}
