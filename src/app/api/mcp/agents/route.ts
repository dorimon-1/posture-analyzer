import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import {
  listConnectedAgentsForUser,
  revokeConnectedAgentForUser,
} from '@/lib/mcp/scopes';
import { requireSession, UnauthorizedError } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const agents = await listConnectedAgentsForUser(getDb(), user.id);
    return NextResponse.json({ agents }, { status: 200 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    return NextResponse.json({ error: 'Failed to load connected agents' }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  try {
    const user = await requireSession(request);
    const url = new URL(request.url);
    let consentId = url.searchParams.get('consentId')?.trim() || '';

    if (!consentId) {
      const body = (await request.json().catch(() => null)) as { consentId?: unknown } | null;
      if (body && typeof body.consentId === 'string') {
        consentId = body.consentId.trim();
      }
    }

    if (!consentId) {
      return NextResponse.json({ error: 'consentId is required' }, { status: 400 });
    }

    const revoked = await revokeConnectedAgentForUser(getDb(), user.id, consentId);
    if (!revoked) {
      return NextResponse.json({ error: 'Connected agent not found' }, { status: 404 });
    }

    return NextResponse.json({ revoked: true }, { status: 200 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    return NextResponse.json({ error: 'Failed to revoke agent access' }, { status: 500 });
  }
}
