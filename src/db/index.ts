import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Pool as NeonPool } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { Pool as PgPool } from 'pg';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { PGlite } from '@electric-sql/pglite';
import * as schema from './schema';

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

export const LOCAL_PGLITE_SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean NOT NULL DEFAULT false,
  "image" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "session_user_id_idx" ON "session" ("user_id");

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "access_token" text,
  "refresh_token" text,
  "id_token" text,
  "access_token_expires_at" timestamp with time zone,
  "refresh_token_expires_at" timestamp with time zone,
  "scope" text,
  "password" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "account_user_id_idx" ON "account" ("user_id");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");

CREATE TABLE IF NOT EXISTS "assessments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "label" text,
  "notes" text,
  "taken_at" timestamp with time zone NOT NULL DEFAULT now(),
  "overall_score" real NOT NULL,
  "deviations_count" integer NOT NULL,
  "estimated_camera_roll_deg" real,
  "global_warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "face_blur_applied" boolean NOT NULL DEFAULT true,
  "analysis_version" text NOT NULL DEFAULT '1.0',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "assessments_user_taken_idx" ON "assessments" ("user_id", "taken_at" DESC);

CREATE TABLE IF NOT EXISTS "assessment_views" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "assessment_id" uuid NOT NULL REFERENCES "assessments"("id") ON DELETE CASCADE,
  "view" text NOT NULL,
  "blob_pathname" text NOT NULL,
  "blob_byte_size" integer NOT NULL,
  "image_width" integer NOT NULL,
  "image_height" integer NOT NULL,
  "flipped_horizontal" boolean NOT NULL DEFAULT false,
  "auto_landmarks" jsonb NOT NULL,
  "world_landmarks" jsonb NOT NULL,
  "manual_overrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "face_blur_box" jsonb,
  "validation_warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "assessment_views_assessment_view_uq" ON "assessment_views" ("assessment_id", "view");

CREATE TABLE IF NOT EXISTS "assessment_deviations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "assessment_id" uuid NOT NULL REFERENCES "assessments"("id") ON DELETE CASCADE,
  "deviation_id" text NOT NULL,
  "order_index" integer NOT NULL,
  "title" text NOT NULL,
  "severity" text NOT NULL,
  "detected" boolean NOT NULL,
  "direction" text NOT NULL,
  "metric_deg" real NOT NULL,
  "abs_metric_deg" real NOT NULL,
  "secondary_metrics" jsonb,
  "deduction" real NOT NULL,
  "finding_text" text NOT NULL,
  "primary_view" text NOT NULL,
  "overlays" jsonb NOT NULL,
  "warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "used_manual_overrides" boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS "assessment_deviations_assessment_dev_uq" ON "assessment_deviations" ("assessment_id", "deviation_id");
`;

export async function ensureLocalPgliteSchema(client: Pick<PGlite, 'exec'>): Promise<void> {
  await client.exec(LOCAL_PGLITE_SCHEMA_DDL);
}

interface DbSingletonState {
  db: AppDatabase;
  close: () => Promise<void>;
}

const globalForDb = globalThis as typeof globalThis & {
  __postureAnalyzerDb?: DbSingletonState;
};

function loadPgliteModules(): {
  PGlite: typeof import('@electric-sql/pglite').PGlite;
  drizzlePglite: typeof import('drizzle-orm/pglite').drizzle;
} {
  const req = createRequire(import.meta.url);
  const pgliteMod = req('@electric-sql/pglite') as typeof import('@electric-sql/pglite');
  const drizzlePgliteMod = req('drizzle-orm/pglite') as typeof import('drizzle-orm/pglite');
  return { PGlite: pgliteMod.PGlite, drizzlePglite: drizzlePgliteMod.drizzle };
}

function createAutoInitPgliteDb(dataDir?: string): DbSingletonState {
  const { PGlite: PGliteCtor, drizzlePglite } = loadPgliteModules();
  if (dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const client = dataDir ? new PGliteCtor(dataDir) : new PGliteCtor();

  let schemaPromise: Promise<void> | null = null;
  const rawExec = client.exec.bind(client);
  const rawQuery = client.query.bind(client);
  const rawTransaction = client.transaction.bind(client);

  const ensureReady = (): Promise<void> => {
    if (!schemaPromise) {
      schemaPromise = rawExec(LOCAL_PGLITE_SCHEMA_DDL).then(() => undefined);
    }
    return schemaPromise;
  };

  // Wrap query and transaction so the first Drizzle/Better Auth operation
  // automatically applies idempotent DDL before running against local PGlite.
  const wrappedClient = Object.create(client) as PGlite;
  wrappedClient.query = (async (...args: Parameters<PGlite['query']>) => {
    await ensureReady();
    return rawQuery(...args);
  }) as PGlite['query'];
  wrappedClient.transaction = (async (...args: Parameters<PGlite['transaction']>) => {
    await ensureReady();
    return rawTransaction(...args);
  }) as PGlite['transaction'];

  const db = drizzlePglite(wrappedClient, { schema }) as unknown as AppDatabase;
  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}

function resolvePgliteDataDir(databaseUrl: string | undefined): string | undefined {
  if (databaseUrl?.startsWith('pglite://')) {
    const raw = databaseUrl.slice('pglite://'.length).trim();
    if (!raw || raw === 'memory' || raw === ':memory:') {
      return undefined;
    }
    return path.resolve(raw);
  }
  return path.resolve(process.cwd(), '.local-db/pglite');
}

export function getDb(): AppDatabase {
  if (globalForDb.__postureAnalyzerDb) {
    return globalForDb.__postureAnalyzerDb.db;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  const explicitDriver = process.env.DB_DRIVER?.trim().toLowerCase();

  const useNeon =
    explicitDriver === 'neon' ||
    (!explicitDriver && Boolean(databaseUrl && databaseUrl.includes('neon.tech')));

  if (useNeon) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required when DB_DRIVER=neon');
    }
    const pool = new NeonPool({ connectionString: databaseUrl });
    const db = drizzleNeon(pool, { schema }) as unknown as AppDatabase;
    globalForDb.__postureAnalyzerDb = {
      db,
      close: async () => {
        await pool.end();
      },
    };
    return db;
  }

  const usePglite =
    explicitDriver === 'pglite' ||
    Boolean(databaseUrl?.startsWith('pglite://')) ||
    (!databaseUrl && process.env.NODE_ENV !== 'production');

  if (usePglite) {
    const state = createAutoInitPgliteDb(resolvePgliteDataDir(databaseUrl));
    globalForDb.__postureAnalyzerDb = state;
    return state.db;
  }

  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL must be set in production (or use pglite:// / DB_DRIVER=pglite for local dev).',
    );
  }

  const pool = new PgPool({ connectionString: databaseUrl });
  const db = drizzleNodePg(pool, { schema }) as unknown as AppDatabase;
  globalForDb.__postureAnalyzerDb = {
    db,
    close: async () => {
      await pool.end();
    },
  };
  return db;
}

let cachedTestTemplateDump: Blob | File | null = null;

export async function createTestDb(): Promise<{ db: AppDatabase; close: () => Promise<void> }> {
  const { PGlite: PGliteCtor, drizzlePglite } = loadPgliteModules();
  let client: PGlite;
  if (cachedTestTemplateDump) {
    client = new PGliteCtor({ loadDataDir: cachedTestTemplateDump });
    await client.waitReady;
  } else {
    client = new PGliteCtor();
    await ensureLocalPgliteSchema(client);
    cachedTestTemplateDump = await client.dumpDataDir('none');
  }
  const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}

export async function resetDbForTest(): Promise<void> {
  const existing = globalForDb.__postureAnalyzerDb;
  globalForDb.__postureAnalyzerDb = undefined;
  if (existing) {
    await existing.close();
  }
}

export { schema };
