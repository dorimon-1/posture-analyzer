import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { compareQuerySchema } from '@/lib/api/assessment-schemas';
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
    const parsed = compareQuerySchema.safeParse({
      a: url.searchParams.get('a'),
      b: url.searchParams.get('b'),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Query parameters a and b must be valid UUIDs', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const service = createAssessmentsService(getDb(), getBlobStorage());
    const result = await service.compareForUser(user.id, parsed.data.a, parsed.data.b);
    if (!result) {
      return NextResponse.json(
        { error: 'One or both assessments were not found' },
        { status: 404 },
      );
    }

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
    return NextResponse.json({ error: 'Failed to compare assessments' }, { status: 500 });
  }
}
