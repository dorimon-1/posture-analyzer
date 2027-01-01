'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Camera, CheckCircle2, ShieldCheck } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import { MCP_SCOPE_PHOTOS, MCP_SCOPE_READ } from '@/lib/mcp/constants';
import { isSafeClientRedirectUrl, safeWindowAssign } from '@/lib/security/safe-redirect';
import { interpolate } from '@/lib/i18n/locales';
import { useI18n } from '@/components/i18n/I18nProvider';
import { PostureCheckLogo } from '@/components/layout/AppHeader';

export interface OAuthConsentCardProps {
  clientName: string;
  clientUri?: string | null;
  userEmail: string;
  requestedScopes: string[];
  hasSignedQuery: boolean;
  onRedirect?: (url: string) => void;
}

function defaultRedirect(url: string): void {
  safeWindowAssign(url);
}

export function OAuthConsentCard({
  clientName,
  clientUri,
  userEmail,
  requestedScopes,
  hasSignedQuery,
  onRedirect,
}: OAuthConsentCardProps) {
  const { messages } = useI18n();
  const [photosApproved, setPhotosApproved] = useState(false);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const normalizedScopes = Array.from(
    new Set(requestedScopes.map((s) => s.trim()).filter(Boolean)),
  );
  const requestsPhotos = normalizedScopes.includes(MCP_SCOPE_PHOTOS);
  const requestsRead = normalizedScopes.includes(MCP_SCOPE_READ) || normalizedScopes.length === 0;
  const requestsOffline = normalizedScopes.includes('offline_access');
  const requestsOpenid = normalizedScopes.includes('openid');

  const displayClient = clientName.trim() || messages.oauthConsent.unknownClient;
  const redirectFn = onRedirect ?? defaultRedirect;

  async function handleDecision(accept: boolean) {
    if (submitting) return;
    setErrorMessage(null);
    setSubmitting(accept ? 'approve' : 'deny');

    try {
      let result: { data?: { redirect?: boolean; url?: string } | null; error?: { message?: string } | null };

      if (accept) {
        const baseScopes = normalizedScopes.filter((s) => s !== MCP_SCOPE_PHOTOS);
        if (requestsPhotos && photosApproved) {
          baseScopes.push(MCP_SCOPE_PHOTOS);
        }
        const scopeString =
          baseScopes.length > 0 ? baseScopes.join(' ') : MCP_SCOPE_READ;

        result = await authClient.oauth2.consent({
          accept: true,
          scope: scopeString,
        });
      } else {
        result = await authClient.oauth2.consent({
          accept: false,
        });
      }

      if (result?.error) {
        setErrorMessage(result.error.message || messages.oauthConsent.errorGeneric);
        return;
      }

      const redirectUrl = result?.data?.url;
      if (redirectUrl) {
        if (!isSafeClientRedirectUrl(redirectUrl)) {
          setErrorMessage(messages.oauthConsent.errorGeneric);
          return;
        }
        redirectFn(redirectUrl);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message ? err.message : messages.oauthConsent.errorGeneric,
      );
    } finally {
      setSubmitting(null);
    }
  }

  if (!hasSignedQuery) {
    return (
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-7 text-center shadow-sm sm:p-8">
          <div className="mb-4 flex items-center justify-center gap-2.5">
            <PostureCheckLogo size={34} />
            <span className="text-lg font-semibold tracking-tight text-[#0F172A]">
              {messages.common.appName}
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
            {messages.oauthConsent.missingRequestTitle}
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">{messages.oauthConsent.missingRequestBody}</p>
          <div className="mt-6">
            <Link
              href="/settings"
              className="inline-flex items-center justify-center rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800"
            >
              {messages.oauthConsent.goToSettings}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md">
      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-7 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex items-center gap-2.5">
            <PostureCheckLogo size={34} />
            <span className="text-lg font-semibold tracking-tight text-[#0F172A]">
              {messages.common.appName}
            </span>
          </div>
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-3 py-1 text-xs font-medium text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
            {messages.oauthConsent.badge}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
            {interpolate(messages.oauthConsent.heading, { client: displayClient })}
          </h1>
          {clientUri ? (
            <p dir="ltr" className="mt-1 truncate max-w-full text-xs font-mono text-[#64748B]">
              {clientUri}
            </p>
          ) : null}
          <p className="mt-2 text-xs text-[#64748B]">
            {messages.oauthConsent.signedInAs}{' '}
            <span className="font-semibold text-[#0F172A]">{userEmail}</span>
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
            {messages.oauthConsent.permissionsLabel}
          </p>

          {requestsRead ? (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-[#0F172A]">
                    {messages.oauthConsent.scopeReadTitle}
                  </span>
                  <span
                    dir="ltr"
                    className="rounded border border-emerald-200 bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-xs text-emerald-800"
                  >
                    {MCP_SCOPE_READ}
                  </span>
                </div>
                <p className="text-xs text-[#475569]">{messages.oauthConsent.scopeReadDesc}</p>
              </div>
            </div>
          ) : null}

          {requestsPhotos ? (
            <label
              htmlFor="scope-photos-opt-in"
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 transition-colors hover:border-amber-300"
            >
              <input
                id="scope-photos-opt-in"
                type="checkbox"
                checked={photosApproved}
                onChange={(e) => setPhotosApproved(e.target.checked)}
                disabled={submitting !== null}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1] accent-[#D98A16]"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Camera className="h-3.5 w-3.5 text-[#D98A16]" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[#0F172A]">
                    {messages.oauthConsent.scopePhotosTitle}
                  </span>
                  <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                    {messages.oauthConsent.optionalBadge}
                  </span>
                </div>
                <p className="text-xs text-[#475569]">{messages.oauthConsent.scopePhotosDesc}</p>
              </div>
            </label>
          ) : null}

          {requestsOpenid ? (
            <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-[#0F172A]">
                  {messages.oauthConsent.scopeOpenidTitle}
                </span>
                <p className="text-xs text-[#64748B]">{messages.oauthConsent.scopeOpenidDesc}</p>
              </div>
            </div>
          ) : null}

          {requestsOffline ? (
            <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-[#0F172A]">
                  {messages.oauthConsent.scopeOfflineTitle}
                </span>
                <p className="text-xs text-[#64748B]">{messages.oauthConsent.scopeOfflineDesc}</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={() => handleDecision(false)}
            disabled={submitting !== null}
            className="flex-1 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting === 'deny'
              ? messages.oauthConsent.denyingButton
              : messages.oauthConsent.denyButton}
          </button>
          <button
            type="button"
            onClick={() => handleDecision(true)}
            disabled={submitting !== null}
            className="flex-1 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting === 'approve'
              ? messages.oauthConsent.approvingButton
              : messages.oauthConsent.approveButton}
          </button>
        </div>
      </div>

      <p className="mt-5 text-center text-xs text-[#64748B]">
        {messages.oauthConsent.footerDisclaimer}
      </p>
    </div>
  );
}
