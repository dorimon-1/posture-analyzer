import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  Bot,
  Calendar,
  FileText,
  GitCompareArrows,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { getDb } from '@/db';
import { createAssessmentsService } from '@/lib/api/assessments-service';
import {
  formatLocalizedDate,
  getLocalizedScoreBandLabel,
  getMessages,
  interpolate,
} from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { getScoreBand } from '@/lib/posture/thresholds';
import { getServerSession } from '@/lib/session';
import { getBlobStorage } from '@/lib/storage/blob-storage';
import { AppHeader } from '@/components/layout/AppHeader';
import { ScoreTrendChart } from '@/components/dashboard/ScoreTrendChart';
import {
  AssessmentHistoryList,
  ExportPdfButton,
} from '@/components/dashboard/AssessmentHistoryList';

export const dynamic = 'force-dynamic';

const HERO_BAND_STYLES = {
  green: {
    scoreText: 'text-[#10B981]',
    ringBg: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    dot: 'bg-[#10B981]',
  },
  amber: {
    scoreText: 'text-[#D98A16]',
    ringBg: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-[#D98A16]',
  },
  red: {
    scoreText: 'text-[#EF4444]',
    ringBg: 'bg-red-50 text-red-700 ring-red-200',
    dot: 'bg-[#EF4444]',
  },
} as const;

export default async function DashboardPage() {
  const session = await getServerSession();
  if (!session) {
    redirect('/login');
  }

  const locale = await getServerLocale();
  const messages = getMessages(locale);

  const service = createAssessmentsService(getDb(), getBlobStorage());
  const { items, total, trend } = await service.listForUser(session.id, {
    sort: 'date_desc',
    limit: 100,
  });

  const latest = items[0] ?? null;
  const previousPoint = trend.length >= 2 ? trend[trend.length - 2] : null;
  const latestPoint = trend.length >= 1 ? trend[trend.length - 1] : null;
  const comparePreviousHref =
    previousPoint && latestPoint
      ? `/compare?a=${encodeURIComponent(previousPoint.id)}&b=${encodeURIComponent(latestPoint.id)}`
      : null;

  const deltaFromPrevious =
    previousPoint && latestPoint
      ? Math.round((latestPoint.overallScore - previousPoint.overallScore) * 10) / 10
      : null;

  const heroBandKey = latest ? getScoreBand(latest.overallScore) : null;
  const heroBand = heroBandKey ? HERO_BAND_STYLES[heroBandKey] : null;
  const heroBandLabel = heroBandKey ? getLocalizedScoreBandLabel(heroBandKey, locale) : null;
  const firstName = session.name?.trim().split(/\s+/)[0] || '';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <AppHeader user={session} />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Page Heading */}
        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              {firstName
                ? interpolate(messages.dashboard.headingWithName, { name: firstName })
                : messages.dashboard.heading}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">{messages.dashboard.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              <Bot className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              <span>{messages.dashboard.connectAgentPill}</span>
            </Link>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#64748B]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              <span>{messages.dashboard.privacyBadge}</span>
            </div>
          </div>
        </div>

        {/* 2-Column Hero Row */}
        <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Card: Latest Posture Score */}
          <section
            aria-label={messages.dashboard.latestScoreSection}
            className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-xs lg:col-span-5"
          >
            {latest && heroBand && heroBandLabel ? (
              <>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                      {messages.dashboard.latestScoreLabel}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${heroBand.ringBg}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${heroBand.dot}`}
                      />
                      {heroBandLabel}
                    </span>
                  </div>

                  <div className="mt-5 flex items-baseline gap-3">
                    <span
                      dir="ltr"
                      className={`text-5xl font-bold tracking-tight tabular-nums ${heroBand.scoreText}`}
                    >
                      {latest.overallScore.toFixed(1)}%
                    </span>

                    {deltaFromPrevious !== null ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          deltaFromPrevious > 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : deltaFromPrevious < 0
                              ? 'bg-red-50 text-red-700'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {deltaFromPrevious > 0 ? (
                          <TrendingUp className="h-3 w-3" aria-hidden="true" />
                        ) : deltaFromPrevious < 0 ? (
                          <TrendingDown className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                        {interpolate(messages.dashboard.vsPrev, {
                          delta: `${deltaFromPrevious > 0 ? '+' : ''}${deltaFromPrevious.toFixed(1)}`,
                        })}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center rounded-full bg-[#F8FAFC] px-3 py-1 text-xs font-semibold tabular-nums text-[#0F172A] ring-1 ring-inset ring-[#E2E8F0]">
                      {latest.deviationsCount}{' '}
                      {latest.deviationsCount === 1
                        ? messages.common.deviationFoundSingular
                        : messages.common.deviationFoundPlural}
                    </span>

                    <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatLocalizedDate(latest.takenAt, locale)}
                    </span>
                  </div>

                  <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                    <p className="truncate text-sm font-semibold text-[#0F172A]">
                      {latest.label?.trim() || messages.common.untitledAssessment}
                    </p>
                    {latest.notes ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-[#64748B]">{latest.notes}</p>
                    ) : (
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {messages.dashboard.defaultScanNote}
                      </p>
                    )}
                  </div>
                </div>

                {/* Quick Action Buttons */}
                <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-[#E2E8F0] pt-5">
                  <Link
                    href={`/assessments/${latest.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    {messages.dashboard.viewReport}
                  </Link>

                  <ExportPdfButton assessmentId={latest.id} label={messages.common.exportPdf} />

                  {comparePreviousHref ? (
                    <Link
                      href={comparePreviousHref}
                      aria-label={messages.dashboard.compareWithPrevious}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                    >
                      <GitCompareArrows className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                      {messages.common.compare}
                    </Link>
                  ) : (
                    <span
                      title={messages.dashboard.compareDisabledTooltip}
                      className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-sm font-medium text-[#94A3B8]"
                    >
                      <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
                      {messages.common.compare}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                    {messages.dashboard.latestScoreLabel}
                  </p>
                  <p className="mt-4 text-4xl font-bold tracking-tight text-[#CBD5E1] tabular-nums">
                    {messages.common.notAvailable}
                  </p>
                  <h2 className="mt-3 text-base font-semibold text-[#0F172A]">
                    {messages.dashboard.emptyHeroTitle}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                    {messages.dashboard.emptyHeroBody}
                  </p>
                </div>

                <div className="mt-6 border-t border-[#E2E8F0] pt-5">
                  <Link
                    href="/assessments/new"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800"
                  >
                    {messages.common.newAssessmentPlus}
                    <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </section>

          {/* Right Card: Posture Score Trend Chart */}
          <div className="lg:col-span-7">
            <ScoreTrendChart points={trend} />
          </div>
        </div>

        {/* Bottom Card: Filterable & Sortable Assessment History */}
        <AssessmentHistoryList initialItems={items} initialTotal={total} latestTrend={trend} />

        {/* Non-Diagnostic Disclaimer */}
        <footer className="mt-8 border-t border-[#E2E8F0] pt-5 text-center text-xs text-[#64748B]">
          {messages.posture.disclaimer}
        </footer>
      </main>
    </div>
  );
}
