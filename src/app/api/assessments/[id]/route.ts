import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { getDb } from '@/db';
import {
  patchAssessmentSchema,
  uuidParamSchema,
} from '@/lib/api/assessment-schemas';
import {
  createAssessmentsService,
  ForbiddenError,
  NotFoundError,
} from '@/lib/api/assessments-service';
import { requireSession, UnauthorizedError } from '@/lib/session';
import { getBlobStorage } from '@/lib/storage/blob-storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function handleRouteError(err: unknown, fallbackMessage: string): NextResponse {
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
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const { id } = await context.params;
    const parsedId = uuidParamSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: 'Invalid assessment ID' }, { status: 400 });
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const detail = await service.getForUser(user.id, parsedId.data);
    if (!detail) {
      return NextResponse.json({ error: 'Assessment not found' }, { status: 404 });
    }

    return NextResponse.json(detail, { status: 200 });
  } catch (err) {
    return handleRouteError(err, 'Failed to fetch assessment');
  }
}

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const { id } = await context.params;
    const parsedId = uuidParamSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: 'Invalid assessment ID' }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsedBody = patchAssessmentSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: 'Invalid patch payload', details: parsedBody.error.flatten() },
        { status: 400 },
      );
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const updated = await service.updateForUser(user.id, parsedId.data, parsedBody.data);
    if (!updated) {
      return NextResponse.json({ error: 'Assessment not found' }, { status: 404 });
    }

    return NextResponse.json(updated, { status: 200 });
  } catch (err) {
    return handleRouteError(err, 'Failed to update assessment');
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const { id } = await context.params;
    const parsedId = uuidParamSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: 'Invalid assessment ID' }, { status: 400 });
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const deleted = await service.deleteForUser(user.id, parsedId.data);
    if (!deleted) {
      return NextResponse.json({ error: 'Assessment not found' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, id: parsedId.data }, { status: 200 });
  } catch (err) {
    return handleRouteError(err, 'Failed to delete assessment');
  }
}
