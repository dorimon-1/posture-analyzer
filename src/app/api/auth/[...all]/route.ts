import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/lib/auth';

const OAUTH_PUBLIC_CORS_PATHS = [
  '/api/auth/oauth2/register',
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/userinfo',
  '/api/auth/oauth2/revoke',
  '/api/auth/oauth2/introspect',
  '/api/auth/jwks',
  '/api/auth/.well-known/',
];

const OAUTH_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, DPoP, MCP-Protocol-Version',
} as const;

function isPublicOAuthEndpoint(request: Request): boolean {
  const { pathname } = new URL(request.url);
  return OAUTH_PUBLIC_CORS_PATHS.some((prefix) =>
    prefix.endsWith('/') ? pathname.startsWith(prefix) : pathname === prefix,
  );
}

function maybeAttachOAuthCors(request: Request, response: Response): Response {
  if (!isPublicOAuthEndpoint(request)) {
    return response;
  }
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(OAUTH_CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function GET(request: Request): Promise<Response> {
  const response = await toNextJsHandler(getAuth()).GET(request);
  return maybeAttachOAuthCors(request, response);
}

export async function POST(request: Request): Promise<Response> {
  const response = await toNextJsHandler(getAuth()).POST(request);
  return maybeAttachOAuthCors(request, response);
}

export async function OPTIONS(request: Request): Promise<Response> {
  if (isPublicOAuthEndpoint(request)) {
    return new Response(null, { status: 204, headers: OAUTH_CORS_HEADERS });
  }
  return new Response(null, { status: 204 });
}
