import { NextResponse } from 'next/server';
import { issueSignedToken } from '@vercel/blob';
import {
  handleUploadPresigned,
  type HandleUploadPresignedBody,
} from '@vercel/blob/client';
import { requireSession, UnauthorizedError } from '@/lib/session';
import {
  getBlobStorage,
  validateUserBlobPathname,
} from '@/lib/storage/blob-storage';

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const UPLOAD_TOKEN_TTL_MS = 10 * 60_000;

class ForbiddenPathnameError extends Error {
  readonly status = 403;

  constructor(message = 'Invalid or unauthorized blob pathname') {
    super(message);
    this.name = 'ForbiddenPathnameError';
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    await requireSession(request);
    return NextResponse.json({ driver: getBlobStorage().driver }, { status: 200 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    return NextResponse.json({ error: 'Failed to inspect upload driver' }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  if (getBlobStorage().driver === 'local') {
    return NextResponse.json(
      { error: 'Presigned uploads are disabled in local storage mode' },
      { status: 404 },
    );
  }

  let body: HandleUploadPresignedBody;
  try {
    body = (await request.json()) as HandleUploadPresignedBody;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  try {
    const jsonResponse = await handleUploadPresigned({
      body,
      request,
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY,
      getSignedToken: async (pathname) => {
        const user = await requireSession(request);
        if (!validateUserBlobPathname(user.id, pathname)) {
          throw new ForbiddenPathnameError();
        }

        const validUntil = Date.now() + UPLOAD_TOKEN_TTL_MS;
        const token = await issueSignedToken({
          pathname,
          operations: ['put'],
          validUntil,
          allowedContentTypes: ['image/jpeg'],
          maximumSizeInBytes: MAX_PHOTO_BYTES,
        });

        return {
          token,
          urlOptions: {
            allowedContentTypes: ['image/jpeg'],
            maximumSizeInBytes: MAX_PHOTO_BYTES,
            addRandomSuffix: true,
            validUntil,
          },
        };
      },
    });

    return NextResponse.json(jsonResponse, { status: 200 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    if (err instanceof ForbiddenPathnameError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    const message = err instanceof Error ? err.message : 'Presign upload failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
