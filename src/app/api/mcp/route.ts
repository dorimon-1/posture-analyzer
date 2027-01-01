import { getDb } from '@/db';
import { getAuth, getMcpResourceUrl } from '@/lib/auth';
import { createPostureMcpRouteHandler, MCP_CORS_HEADERS } from '@/lib/mcp/handler';
import { getBlobStorage } from '@/lib/storage/blob-storage';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const handler = createPostureMcpRouteHandler({
    auth: getAuth(),
    db: getDb(),
    storage: getBlobStorage(),
    resource: getMcpResourceUrl(),
  });
  return handler(request);
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: MCP_CORS_HEADERS,
  });
}
