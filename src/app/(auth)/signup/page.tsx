import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { getEnabledOAuthProviders } from '@/lib/auth';
import { getMessages } from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { AuthForm } from '@/components/auth/AuthForm';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: messages.meta.signupTitle,
    description: messages.meta.signupDescription,
  };
}

interface SignupPageProps {
  searchParams?: Promise<{ next?: string | string[] }>;
}

function resolveNextPath(raw?: string | string[]): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate) return '/';
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed === '/login' ||
    trimmed === '/signup' ||
    trimmed.startsWith('/login?') ||
    trimmed.startsWith('/signup?')
  ) {
    return '/';
  }
  return trimmed;
}

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const resolvedParams = searchParams ? await searchParams : undefined;
  const nextPath = resolveNextPath(resolvedParams?.next);

  const session = await getServerSession();
  if (session) {
    redirect(nextPath);
  }

  const enabledOAuth = getEnabledOAuthProviders();

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] px-4 pb-12 pt-16 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F172A] via-[#10B981] to-[#D98A16]"
      />
      <div className="absolute end-4 top-4 z-10 sm:end-6 sm:top-6">
        <LanguageSwitcher />
      </div>
      <AuthForm mode="signup" enabledOAuth={enabledOAuth} nextPath={nextPath} />
    </main>
  );
}
