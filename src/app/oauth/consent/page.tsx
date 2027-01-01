import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { oauthClient } from '@/db/schema';
import { getServerSession } from '@/lib/session';
import { getMessages } from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { OAuthConsentCard } from '@/components/auth/OAuthConsentCard';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: messages.meta.consentTitle,
    description: messages.meta.consentDescription,
  };
}

interface ConsentPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function serializeSearchParams(params?: Record<string, string | string[] | undefined>): string {
  if (!params) return '';
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        urlParams.append(key, item);
      }
    } else if (typeof value === 'string') {
      urlParams.set(key, value);
    }
  }
  return urlParams.toString();
}

export default async function OAuthConsentPage({ searchParams }: ConsentPageProps) {
  const resolvedParams = searchParams ? await searchParams : undefined;
  const queryString = serializeSearchParams(resolvedParams);

  const session = await getServerSession();
  if (!session) {
    const nextTarget = queryString ? `/oauth/consent?${queryString}` : '/oauth/consent';
    redirect(`/login?next=${encodeURIComponent(nextTarget)}`);
  }

  const clientId = firstParam(resolvedParams?.client_id).trim();
  const rawScope = firstParam(resolvedParams?.scope).trim();
  const hasSignedQuery = Boolean(firstParam(resolvedParams?.sig).trim() && clientId);

  let clientName = '';
  let clientUri: string | null = null;

  if (clientId) {
    try {
      const [row] = await getDb()
        .select({
          name: oauthClient.name,
          uri: oauthClient.uri,
        })
        .from(oauthClient)
        .where(eq(oauthClient.clientId, clientId))
        .limit(1);

      if (row) {
        clientName = row.name ?? '';
        clientUri = row.uri ?? null;
      }
    } catch {
      // Fallback gracefully to unknown client name if lookup fails
    }
  }

  const requestedScopes = rawScope ? rawScope.split(/\s+/).filter(Boolean) : [];

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] px-4 pb-12 pt-16 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F172A] via-[#10B981] to-[#D98A16]"
      />
      <div className="absolute end-4 top-4 z-10 sm:end-6 sm:top-6">
        <LanguageSwitcher />
      </div>
      <OAuthConsentCard
        clientName={clientName}
        clientUri={clientUri}
        userEmail={session.email}
        requestedScopes={requestedScopes}
        hasSignedQuery={hasSignedQuery}
      />
    </main>
  );
}
