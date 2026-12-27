import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { getDb, type AppDatabase } from '@/db';
import * as schema from '@/db/schema';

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

export function createAuth(
  dbInstance?: AppDatabase,
  opts?: { useNextCookies?: boolean },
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

  const baseURL =
    process.env.BETTER_AUTH_URL ||
    (dbInstance || process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : undefined);

  const useNextCookies = opts?.useNextCookies ?? !dbInstance;

  return betterAuth({
    secret,
    baseURL,
    database: drizzleAdapter(dbInstance ?? getDb(), {
      provider: 'pg',
      schema,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders,
    plugins: useNextCookies ? [nextCookies()] : [],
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
