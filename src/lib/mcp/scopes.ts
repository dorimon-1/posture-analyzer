import { and, desc, eq } from 'drizzle-orm';
import type { JWTPayload } from 'jose';
import type { AppDatabase } from '@/db';
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from '@/db/schema';

export interface ConnectedAgent {
  consentId: string;
  clientId: string;
  clientName: string;
  clientUri: string | null;
  clientIcon: string | null;
  scopes: string[];
  createdAt: string;
  updatedAt: string;
}

export function parseScopesFromClaims(claims: JWTPayload): Set<string> {
  const raw = claims.scope;
  if (typeof raw === 'string') {
    return new Set(raw.split(/\s+/).filter(Boolean));
  }
  if (Array.isArray(raw)) {
    return new Set(raw.filter((s): s is string => typeof s === 'string' && s.trim().length > 0));
  }
  return new Set();
}

export function extractClientIdFromClaims(claims: JWTPayload): string | null {
  if (typeof claims.azp === 'string' && claims.azp.trim().length > 0) {
    return claims.azp.trim();
  }
  const clientId = (claims as Record<string, unknown>).client_id;
  if (typeof clientId === 'string' && clientId.trim().length > 0) {
    return clientId.trim();
  }
  return null;
}

export async function hasActiveConsent(
  db: AppDatabase,
  userId: string,
  clientId: string,
): Promise<{ active: boolean; scopes: Set<string> }> {
  const rows = await db
    .select({ scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));

  if (rows.length === 0) {
    return { active: false, scopes: new Set() };
  }

  const scopes = new Set<string>();
  for (const row of rows) {
    for (const s of row.scopes ?? []) {
      scopes.add(s);
    }
  }
  return { active: true, scopes };
}

export async function listConnectedAgentsForUser(
  db: AppDatabase,
  userId: string,
): Promise<ConnectedAgent[]> {
  const rows = await db
    .select({
      consentId: oauthConsent.id,
      clientId: oauthConsent.clientId,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      updatedAt: oauthConsent.updatedAt,
      clientName: oauthClient.name,
      clientUri: oauthClient.uri,
      clientIcon: oauthClient.icon,
    })
    .from(oauthConsent)
    .leftJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt), desc(oauthConsent.createdAt));

  return rows.map((row) => ({
    consentId: row.consentId,
    clientId: row.clientId,
    clientName: row.clientName?.trim() || row.clientId,
    clientUri: row.clientUri ?? null,
    clientIcon: row.clientIcon ?? null,
    scopes: row.scopes ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function revokeConnectedAgentForUser(
  db: AppDatabase,
  userId: string,
  consentId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: oauthConsent.id,
        clientId: oauthConsent.clientId,
      })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.id, consentId), eq(oauthConsent.userId, userId)))
      .limit(1);

    if (!existing) {
      return false;
    }

    await tx
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.id, consentId), eq(oauthConsent.userId, userId)));

    await tx
      .delete(oauthAccessToken)
      .where(
        and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, existing.clientId)),
      );

    await tx
      .delete(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.userId, userId),
          eq(oauthRefreshToken.clientId, existing.clientId),
        ),
      );

    return true;
  });
}
