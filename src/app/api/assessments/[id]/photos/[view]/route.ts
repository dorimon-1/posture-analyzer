import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { uuidParamSchema, viewTypeSchema } from '@/lib/api/assessment-schemas';
import {
  createAssessmentsService,
  ForbiddenError,
  NotFoundError,
} from '@/lib/api/assessments-service';
import { requireSession, UnauthorizedError } from '@/lib/session';
import { getBlobStorage } from '@/lib/storage/blob-storage';

interface RouteContext {
  params: Promise<{ id: string; view: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireSession(request);
    const { id, view } = await context.params;

    const parsedId = uuidParamSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: 'Invalid assessment ID' }, { status: 400 });
    }

    const parsedView = viewTypeSchema.safeParse(view);
    if (!parsedView.success) {
      return NextResponse.json({ error: 'Invalid view type' }, { status: 400 });
    }

    const ifNoneMatch = request.headers.get('if-none-match') ?? undefined;
    const service = createAssessmentsService(getDb(), getBlobStorage());
    const result = await service.streamPhotoForUser(
      user.id,
      parsedId.data,
      parsedView.data,
      ifNoneMatch,
    );

    if (!result) {
      return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
    }

    const headers = new Headers({
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });

    if (result.etag) {
      headers.set('ETag', result.etag);
    }

    if (result.status === 304) {
      return new Response(null, { status: 304, headers });
    }

    headers.set('Content-Type', result.contentType || 'image/jpeg');
    return new Response(result.stream, { status: 200, headers });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    return NextResponse.json({ error: 'Failed to stream photo' }, { status: 500 });
  }
}
