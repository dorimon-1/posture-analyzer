import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { jwt } from 'better-auth/plugins';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { mcp } from '@better-auth/mcp';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { getDb, type AppDatabase } from '@/db';
import * as schema from '@/db/schema';
import {
  MCP_DEFAULT_SCOPES,
  MCP_SCOPE_PHOTOS,
  MCP_SCOPE_READ,
  MCP_SCOPES,
} from './mcp/constants';

export { MCP_DEFAULT_SCOPES, MCP_SCOPE_PHOTOS, MCP_SCOPE_READ, MCP_SCOPES };

const DEV_TEST_FALLBACK_SECRET = 'dev-posture-analyzer-secret-at-least-32-chars-0000';

export interface EnabledOAuthProviders {
  google: boolean;
  github: boolean;
}

export function getEnabledOAuthProviders(): EnabledOAuthProviders {
  return {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
  };
}

export function resolveAuthBaseUrl(fallbackToLocalhost = true): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    const normalized = vercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    return `https://${normalized}`;
  }
  if (fallbackToLocalhost) {
    return 'http://localhost:3000';
  }
  return 'http://localhost:3000';
}

export function getMcpResourceUrl(baseURL?: string): string {
  const resolved = (baseURL ?? resolveAuthBaseUrl()).replace(/\/+$/, '');
  return `${resolved}/api/mcp`;
}

export function createAuth(
  dbInstance?: AppDatabase,
  opts?: { useNextCookies?: boolean; baseURL?: string },
) {
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const githubClientId = process.env.GITHUB_CLIENT_ID;
  const githubClientSecret = process.env.GITHUB_CLIENT_SECRET;

  const socialProviders: NonNullable<Parameters<typeof betterAuth>[0]>['socialProviders'] = {};
  if (googleClientId && googleClientSecret) {
    socialProviders.google = {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
    };
  }
  if (githubClientId && githubClientSecret) {
    socialProviders.github = {
      clientId: githubClientId,
      clientSecret: githubClientSecret,
    };
  }

  const secret =
    process.env.BETTER_AUTH_SECRET ||
    (dbInstance || process.env.NODE_ENV !== 'production' ? DEV_TEST_FALLBACK_SECRET : undefined);

  const baseURL = opts?.baseURL?.replace(/\/+$/, '') || resolveAuthBaseUrl(true);
  const mcpResource = getMcpResourceUrl(baseURL);
  const useNextCookies = opts?.useNextCookies ?? !dbInstance;

  const plugins = [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: '/login',
      consentPage: '/oauth/consent',
      resource: mcpResource,
      scopes: [...MCP_SCOPES],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
      clientRegistrationDefaultScopes: [...MCP_SCOPES],
    }),
    cimd({
      fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
    }),
    ...(useNextCookies ? [nextCookies()] : []),
  ];

  return betterAuth({
    secret,
    baseURL,
    disabledPaths: ['/token'],
    database: drizzleAdapter(dbInstance ?? getDb(), {
      provider: 'pg',
      schema,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders,
    plugins,
  });
}

type AuthInstance = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as typeof globalThis & {
  __postureAnalyzerAuth?: AuthInstance;
};

export function getAuth(): AuthInstance {
  if (!globalForAuth.__postureAnalyzerAuth) {
    globalForAuth.__postureAnalyzerAuth = createAuth();
  }
  return globalForAuth.__postureAnalyzerAuth;
}

export function resetAuthForTest(): void {
  globalForAuth.__postureAnalyzerAuth = undefined;
}
