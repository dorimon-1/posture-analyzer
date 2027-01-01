import { oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { getAuth } from '@/lib/auth';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
} as const;

export async function GET(request: Request): Promise<Response> {
  const handler = oauthProviderOpenIdConfigMetadata(getAuth(), { headers: CORS_HEADERS });
  return handler(request);
}

export async function HEAD(request: Request): Promise<Response> {
  const response = await GET(request);
  return new Response(null, { status: response.status, headers: response.headers });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
