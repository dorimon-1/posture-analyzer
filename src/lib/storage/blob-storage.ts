import { LocalFsBlobStorage } from './local-fs-blob';
import { VercelBlobStorage } from './vercel-blob';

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validateUserBlobPathname(userId: string, pathname: string): boolean {
  if (!userId || !pathname) {
    return false;
  }
  if (
    pathname.startsWith('/') ||
    pathname.includes('..') ||
    pathname.includes('\0') ||
    pathname.includes('//')
  ) {
    return false;
  }
  const escapedUserId = escapeRegExp(userId);
  const pattern = new RegExp(`^users/${escapedUserId}/[a-zA-Z0-9/_-]+\\.jpg$`);
  return pattern.test(pathname);
}

let cachedStorage: BlobStorage | null = null;

export function getBlobStorage(): BlobStorage {
  if (cachedStorage) {
    return cachedStorage;
  }

  const explicitDriver = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  const hasVercelCreds = Boolean(
    process.env.BLOB_STORE_ID?.trim() || process.env.BLOB_READ_WRITE_TOKEN?.trim(),
  );

  const useLocal =
    explicitDriver === 'local' || (explicitDriver !== 'vercel' && !hasVercelCreds);

  cachedStorage = useLocal
    ? new LocalFsBlobStorage(process.env.LOCAL_BLOB_DIR)
    : new VercelBlobStorage();

  return cachedStorage;
}

export function resetBlobStorageForTest(): void {
  cachedStorage = null;
}
