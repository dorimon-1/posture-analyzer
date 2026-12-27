import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { getEnabledOAuthProviders } from '@/lib/auth';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata: Metadata = {
  title: 'Create account — PostureCheck',
  description: 'Create your private PostureCheck account to track standing posture over time.',
};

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
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] px-4 py-12 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F172A] via-[#10B981] to-[#D98A16]"
      />
      <AuthForm mode="signup" enabledOAuth={enabledOAuth} nextPath={nextPath} />
    </main>
  );
}
