import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/layout/AppHeader';
import { NewAssessmentWizard } from '@/components/wizard/NewAssessmentWizard';
import { getMessages } from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { getServerSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  return {
    title: `${t.wizard.title} — ${t.common.appName}`,
    description: t.wizard.subtitle,
  };
}

export default async function NewAssessmentPage() {
  const session = await getServerSession();
  if (!session) {
    redirect('/login?next=/assessments/new');
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <AppHeader user={session} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <NewAssessmentWizard userId={session.id} />
      </main>
    </div>
  );
}
