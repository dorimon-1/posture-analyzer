import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { getDb } from '@/db';
import {
  createAssessmentSchema,
  listAssessmentsQuerySchema,
} from '@/lib/api/assessment-schemas';
import {
  createAssessmentsService,
  ForbiddenError,
  NotFoundError,
} from '@/lib/api/assessments-service';
import { requireSession, UnauthorizedError } from '@/lib/session';
import { getBlobStorage } from '@/lib/storage/blob-storage';

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const url = new URL(request.url);
    const rawQuery = {
      sort: url.searchParams.get('sort') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
      minScore: url.searchParams.get('minScore') ?? undefined,
      maxScore: url.searchParams.get('maxScore') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    };

    const parsed = listAssessmentsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const result = await service.listForUser(user.id, parsed.data);
    return NextResponse.json(result, { status: 200 });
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
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: err.flatten() },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: 'Failed to list assessments' }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireSession(request);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = createAssessmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid assessment payload', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const created = await service.createForUser(user.id, parsed.data);
    return NextResponse.json({ id: created.id, assessment: created }, { status: 201 });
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
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: err.flatten() },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: 'Failed to create assessment' }, { status: 500 });
  }
}
