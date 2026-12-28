import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CompareClient } from '@/components/compare/CompareClient';
import { AppHeader } from '@/components/layout/AppHeader';
import { getDb } from '@/db';
import { uuidParamSchema } from '@/lib/api/assessment-schemas';
import { createAssessmentsService } from '@/lib/api/assessments-service';
import { getMessages } from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { getServerSession } from '@/lib/session';
import { getBlobStorage } from '@/lib/storage/blob-storage';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  return {
    title: `${t.compare.title} — ${t.common.appName}`,
    description: t.compare.subtitle,
  };
}

export interface ComparePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValidUuid(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const parsed = uuidParamSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export default async function ComparePage({ searchParams }: ComparePageProps) {
  const session = await getServerSession();
  if (!session) {
    redirect('/login');
  }

  const resolvedParams = await searchParams;
  const service = createAssessmentsService(getDb(), getBlobStorage());
  const { items } = await service.listForUser(session.id, {
    sort: 'date_desc',
    limit: 100,
    offset: 0,
  });

  let baselineId = firstValidUuid(resolvedParams.a);
  let followUpId = firstValidUuid(resolvedParams.b);

  if (items.length >= 2) {
    if (!baselineId && !followUpId) {
      baselineId = items[1].id;
      followUpId = items[0].id;
    } else if (!baselineId && followUpId) {
      baselineId = items.find((item) => item.id !== followUpId)?.id ?? items[0].id;
    } else if (baselineId && !followUpId) {
      followUpId = items.find((item) => item.id !== baselineId)?.id ?? items[0].id;
    }
  }

  let comparisonResult =
    baselineId && followUpId
      ? await service.compareForUser(session.id, baselineId, followUpId)
      : null;

  // Fall back to previous-vs-latest if query param IDs were invalid/unowned
  if (!comparisonResult && items.length >= 2) {
    comparisonResult = await service.compareForUser(
      session.id,
      items[1].id,
      items[0].id,
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <AppHeader user={session} />
      <CompareClient
        summaries={items}
        initialBaseline={comparisonResult?.baseline ?? null}
        initialFollowUp={comparisonResult?.followUp ?? null}
        initialComparison={comparisonResult?.comparison ?? null}
      />
    </div>
  );
}
