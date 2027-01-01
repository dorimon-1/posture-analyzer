import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/db';
import { getMcpResourceUrl } from '@/lib/auth';
import { getMessages } from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { listConnectedAgentsForUser } from '@/lib/mcp/scopes';
import { getServerSession } from '@/lib/session';
import { AppHeader } from '@/components/layout/AppHeader';
import { ConnectedAgentsSettings } from '@/components/settings/ConnectedAgentsSettings';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: messages.meta.settingsTitle,
    description: messages.meta.settingsDescription,
  };
}

async function resolveDisplayMcpEndpointUrl(): Promise<string> {
  if (process.env.BETTER_AUTH_URL?.trim()) {
    return getMcpResourceUrl();
  }
  try {
    const hdrs = await headers();
    const host = hdrs.get('x-forwarded-host') || hdrs.get('host');
    const proto = hdrs.get('x-forwarded-proto') || (host?.startsWith('localhost') ? 'http' : 'https');
    if (host) {
      return `${proto}://${host}/api/mcp`;
    }
  } catch {
    // Fallback to configured/default URL outside request context
  }
  return getMcpResourceUrl();
}

export default async function SettingsPage() {
  const session = await getServerSession();
  if (!session) {
    redirect('/login?next=%2Fsettings');
  }

  const [agents, mcpEndpointUrl] = await Promise.all([
    listConnectedAgentsForUser(getDb(), session.id),
    resolveDisplayMcpEndpointUrl(),
  ]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <AppHeader user={session} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <ConnectedAgentsSettings
          mcpEndpointUrl={mcpEndpointUrl}
          initialAgents={agents}
        />
      </main>
    </div>
  );
}
