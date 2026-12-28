import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { AppHeader } from '@/components/layout/AppHeader';
import { AssessmentReportClient } from '@/components/report/AssessmentReportClient';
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
    title: t.meta.title,
    description: t.meta.description,
  };
}

export interface AssessmentDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AssessmentDetailPage({
  params,
}: AssessmentDetailPageProps) {
  const session = await getServerSession();
  if (!session) {
    redirect('/login');
  }

  const { id } = await params;
  const parsedId = uuidParamSchema.safeParse(id);
  if (!parsedId.success) {
    notFound();
  }

  const service = createAssessmentsService(getDb(), getBlobStorage());
  const assessment = await service.getForUser(session.id, parsedId.data);
  if (!assessment) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <AppHeader user={session} />
      <AssessmentReportClient initialAssessment={assessment} />
    </div>
  );
}
