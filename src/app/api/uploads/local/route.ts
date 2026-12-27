import { NextResponse } from 'next/server';
import { requireSession, UnauthorizedError } from '@/lib/session';
import {
  getBlobStorage,
  validateUserBlobPathname,
} from '@/lib/storage/blob-storage';
import { LocalFsBlobStorage } from '@/lib/storage/local-fs-blob';

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export async function PUT(request: Request): Promise<NextResponse> {
  const storage = getBlobStorage();
  if (storage.driver !== 'local' || !(storage instanceof LocalFsBlobStorage)) {
    return NextResponse.json(
      { error: 'Local uploads are disabled when using cloud storage' },
      { status: 404 },
    );
  }

  let user;
  try {
    user = await requireSession(request);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    return NextResponse.json({ error: 'Authentication failed' }, { status: 500 });
  }

  const url = new URL(request.url);
  const pathname = url.searchParams.get('pathname') ?? '';
  if (!validateUserBlobPathname(user.id, pathname)) {
    return NextResponse.json({ error: 'Invalid or unauthorized blob pathname' }, { status: 403 });
  }

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim();
  if (contentType !== 'image/jpeg') {
    return NextResponse.json({ error: 'Content-Type must be image/jpeg' }, { status: 415 });
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: 'File exceeds maximum allowed size of 2 MB' }, { status: 413 });
    }
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json({ error: 'Empty upload body' }, { status: 400 });
  }
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: 'File exceeds maximum allowed size of 2 MB' }, { status: 413 });
  }

  await storage.putLocal(pathname, bytes);

  return NextResponse.json(
    {
      pathname,
      byteSize: bytes.byteLength,
    },
    { status: 200 },
  );
}
