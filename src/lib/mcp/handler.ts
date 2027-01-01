import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { AppDatabase } from '@/db';
import { createAssessmentsService } from '@/lib/api/assessments-service';
import {
  getMcpResourceUrl,
  MCP_SCOPE_READ,
  type createAuth,
} from '@/lib/auth';
import type { BlobStorage } from '@/lib/storage/blob-storage';
import {
  createSlidingWindowRateLimiter,
  type SlidingWindowRateLimiter,
} from './rate-limit';
import {
  extractClientIdFromClaims,
  hasActiveConsent,
  parseScopesFromClaims,
} from './scopes';
import { createPostureMcpServer, type McpToolCallLogEntry } from './tools';

export const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Accept, MCP-Protocol-Version, MCP-Session-Id, DPoP',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, MCP-Protocol-Version, MCP-Session-Id',
};

function withCorsHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function buildRevokedChallengeResponse(resource: string): Response {
  const url = new URL(resource);
  const resourcePath = url.pathname.replace(/\/$/, '');
  const metadataUrl = `${url.origin}/.well-known/oauth-protected-resource${resourcePath}`;
  return withCorsHeaders(
    new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Authorization has been revoked',
        },
        id: null,
      }),
      {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer error="invalid_token", error_description="Authorization has been revoked", resource_metadata="${metadataUrl}", scope="${MCP_SCOPE_READ}"`,
        },
      },
    ),
  );
}

function buildRateLimitedResponse(retryAfterSeconds: number): Response {
  return withCorsHeaders(
    new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Rate limit exceeded. Please retry later.',
        },
        id: null,
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(retryAfterSeconds),
        },
      },
    ),
  );
}

export interface CreatePostureMcpHandlerOptions {
  auth: ReturnType<typeof createAuth>;
  db: AppDatabase;
  storage: BlobStorage;
  resource?: string;
  rateLimiter?: SlidingWindowRateLimiter;
  logToolCall?: (entry: McpToolCallLogEntry) => void;
}

const globalRateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 60,
  windowMs: 60_000,
});

export function createPostureMcpRouteHandler(
  opts: CreatePostureMcpHandlerOptions,
): (request: Request) => Promise<Response> {
  const resource = opts.resource ?? getMcpResourceUrl();
  const rateLimiter = opts.rateLimiter ?? globalRateLimiter;
  const service = createAssessmentsService(opts.db, opts.storage);

  const protectedHandler = requireMcpAuth(
    opts.auth,
    async (request, claims) => {
      const userId = typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub.trim() : null;
      const clientId = extractClientIdFromClaims(claims);
      if (!userId || !clientId) {
        return buildRevokedChallengeResponse(resource);
      }

      // Immediate revocation check: verify an active oauthConsent row still exists
      // so revoking an agent in Settings immediately invalidates its JWT access tokens.
      const consent = await hasActiveConsent(opts.db, userId, clientId);
      if (!consent.active || !consent.scopes.has(MCP_SCOPE_READ)) {
        return buildRevokedChallengeResponse(resource);
      }

      // Effective scopes are the intersection of token scopes and active consent scopes
      const tokenScopes = parseScopesFromClaims(claims);
      const effectiveScopes = new Set<string>();
      for (const scope of tokenScopes) {
        if (consent.scopes.has(scope)) {
          effectiveScopes.add(scope);
        }
      }
      if (!effectiveScopes.has(MCP_SCOPE_READ)) {
        return buildRevokedChallengeResponse(resource);
      }

      const limitResult = rateLimiter.check(userId);
      if (!limitResult.allowed) {
        return buildRateLimitedResponse(limitResult.retryAfterSeconds);
      }

      // Supports both 2025 Streamable HTTP clients and 2026-07-28 stateless clients
      const mcpHandler = createMcpHandler(() =>
        createPostureMcpServer({
          userId,
          grantedScopes: effectiveScopes,
          service,
          logToolCall: opts.logToolCall,
        }),
      );

      const authHeader = request.headers.get('authorization') ?? '';
      const rawToken = authHeader.replace(/^(?:Bearer|DPoP)\s+/i, '').trim();

      const response = await mcpHandler.fetch(request, {
        authInfo: {
          token: rawToken,
          clientId,
          scopes: [...effectiveScopes],
          expiresAt: typeof claims.exp === 'number' ? claims.exp : undefined,
        },
      });

      return withCorsHeaders(response);
    },
    {
      resource,
      requiredScopes: [MCP_SCOPE_READ],
      challengeScopes: [MCP_SCOPE_READ],
    },
  );

  return async (request: Request) => {
    const response = await protectedHandler(request);
    return withCorsHeaders(response);
  };
}
