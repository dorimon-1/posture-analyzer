import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BlobStorage, BlobStreamResult } from './blob-storage';

function normalizeEtag(etag: string): string {
  return etag.trim().replace(/^W\//i, '');
}

export class LocalFsBlobStorage implements BlobStorage {
  readonly driver = 'local' as const;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(
      /*turbopackIgnore: true*/ rootDir ?? process.env.LOCAL_BLOB_DIR ?? '.local-blobs',
    );
  }

  private resolveSafePath(pathname: string): string {
    if (!pathname || pathname.startsWith('/') || pathname.includes('\0') || pathname.includes('..')) {
      throw new Error(`Invalid local blob pathname: ${pathname}`);
    }
    const resolved = path.resolve(this.rootDir, pathname);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error(`Blob pathname escapes storage root: ${pathname}`);
    }
    return resolved;
  }

  async putLocal(pathname: string, bytes: Uint8Array): Promise<void> {
    const fullPath = this.resolveSafePath(pathname);
    await fs.promises.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.promises.writeFile(fullPath, bytes);
  }

  async getSignedReadUrl(pathname: string, _ttlSeconds = 600): Promise<string> {
    this.resolveSafePath(pathname);
    return `/api/uploads/local?pathname=${encodeURIComponent(pathname)}`;
  }

  async getStream(pathname: string, ifNoneMatch?: string): Promise<BlobStreamResult | null> {
    const fullPath = this.resolveSafePath(pathname);
    let buffer: Buffer;
    try {
      buffer = await fs.promises.readFile(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }

    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32);
    const etag = `W/"${hash}"`;

    if (ifNoneMatch && normalizeEtag(ifNoneMatch) === normalizeEtag(etag)) {
      return {
        status: 304,
        stream: null,
        contentType: 'image/jpeg',
        etag,
      };
    }

    const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });

    return {
      status: 200,
      stream,
      contentType: 'image/jpeg',
      etag,
    };
  }

  async deleteMany(pathnames: string[]): Promise<void> {
    for (const pathname of pathnames) {
      const fullPath = this.resolveSafePath(pathname);
      try {
        await fs.promises.unlink(fullPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw err;
        }
      }
    }
  }
}
