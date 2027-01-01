'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import type { EnabledOAuthProviders } from '@/lib/auth';
import { safeWindowAssign } from '@/lib/security/safe-redirect';
import { interpolate } from '@/lib/i18n/locales';
import { useI18n } from '@/components/i18n/I18nProvider';
import { PostureCheckLogo } from '@/components/layout/AppHeader';

export interface AuthFormProps {
  mode: 'login' | 'signup';
  enabledOAuth?: EnabledOAuthProviders;
  oauthProviders?: EnabledOAuthProviders;
  nextPath?: string;
  oauthQueryString?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeNextPath(raw?: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  if (trimmed === '/login' || trimmed === '/signup' || trimmed.startsWith('/login?') || trimmed.startsWith('/signup?')) {
    return '/';
  }
  return trimmed;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.48 2 2 6.58 2 12.24c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.38 9.38 0 0 1 12 6.96c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.24C22 6.58 17.52 2 12 2Z"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  enabledOAuth,
  oauthProviders,
  nextPath,
  oauthQueryString,
}: AuthFormProps) {
  const router = useRouter();
  const { messages } = useI18n();
  const providers: EnabledOAuthProviders = enabledOAuth ??
    oauthProviders ?? {
      google: false,
      github: false,
    };
  const destination = sanitizeNextPath(nextPath);
  const isSignup = mode === 'signup';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [socialPending, setSocialPending] = useState<'google' | 'github' | null>(null);

  const hasAnyOAuth = Boolean(providers.google || providers.github);
  const altBase = isSignup ? '/login' : '/signup';
  const altHref = oauthQueryString
    ? `${altBase}?${oauthQueryString}`
    : destination !== '/'
      ? `${altBase}?next=${encodeURIComponent(destination)}`
      : altBase;

  function validate(): string | null {
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (isSignup && trimmedName.length < 2) {
      return messages.auth.errors.invalidName;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      return messages.auth.errors.invalidEmail;
    }
    if (!password) {
      return messages.auth.errors.missingPassword;
    }
    if (isSignup && password.length < 8) {
      return messages.auth.errors.shortPassword;
    }
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || socialPending) return;

    const validationError = validate();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setErrorMessage(null);
    setSubmitting(true);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    try {
      const result = isSignup
        ? await authClient.signUp.email({
            name: trimmedName,
            email: trimmedEmail,
            password,
          })
        : await authClient.signIn.email({
            email: trimmedEmail,
            password,
          });

      if (result?.error) {
        setErrorMessage(
          result.error.message ||
            (isSignup
              ? messages.auth.errors.signupFailed
              : messages.auth.errors.invalidCredentials),
        );
        return;
      }

      const dataObj = result?.data as { redirect?: boolean; url?: string } | null | undefined;
      if (dataObj?.redirect && typeof dataObj.url === 'string' && dataObj.url.length > 0) {
        if (safeWindowAssign(dataObj.url)) {
          return;
        }
      }

      router.push(destination);
      router.refresh();
    } catch (err) {
      const fallback = isSignup
        ? messages.auth.errors.signupFailed
        : messages.auth.errors.signInFailed;
      setErrorMessage(err instanceof Error && err.message ? err.message : fallback);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSocialSignIn(provider: 'google' | 'github') {
    if (submitting || socialPending) return;
    setErrorMessage(null);
    setSocialPending(provider);
    const providerName = provider === 'google' ? 'Google' : 'GitHub';
    try {
      const callbackURL = oauthQueryString
        ? `/api/auth/oauth2/authorize?${oauthQueryString}`
        : destination;
      const result = await authClient.signIn.social({
        provider,
        callbackURL,
      });
      if (result?.error) {
        setErrorMessage(
          result.error.message ||
            interpolate(messages.auth.errors.oauthFailed, { provider: providerName }),
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : interpolate(messages.auth.errors.oauthFailed, { provider: providerName }),
      );
    } finally {
      setSocialPending(null);
    }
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
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-3 py-1 text-[11px] font-medium text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
            {messages.auth.privacyBadge}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            {isSignup ? messages.auth.signupHeading : messages.auth.loginHeading}
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            {isSignup ? messages.auth.signupSubtitle : messages.auth.loginSubtitle}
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

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {isSignup ? (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#0F172A]"
              >
                {messages.auth.fullNameLabel}
              </label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                placeholder={messages.auth.fullNamePlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting || socialPending !== null}
                className="block w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 transition-colors focus:border-[#0F172A] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/10 disabled:opacity-60"
              />
            </div>
          ) : null}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#0F172A]"
            >
              {messages.auth.emailLabel}
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder={messages.auth.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting || socialPending !== null}
              className="block w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 transition-colors focus:border-[#0F172A] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/10 disabled:opacity-60"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[#0F172A]"
              >
                {messages.auth.passwordLabel}
              </label>
              {isSignup ? (
                <span className="text-[11px] text-[#64748B]">{messages.auth.passwordMinHint}</span>
              ) : null}
            </div>
            <div className="relative">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                placeholder={
                  isSignup
                    ? messages.auth.passwordSignupPlaceholder
                    : messages.auth.passwordLoginPlaceholder
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting || socialPending !== null}
                className="block w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 ps-3.5 pe-10 text-sm text-[#0F172A] placeholder:text-slate-400 transition-colors focus:border-[#0F172A] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/10 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                aria-pressed={showPassword}
                className="absolute inset-y-0 end-0 flex items-center pe-3 text-[#64748B] hover:text-[#0F172A]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || socialPending !== null}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Lock className="h-4 w-4 text-slate-300" aria-hidden="true" />
            {submitting
              ? isSignup
                ? messages.auth.creatingAccountButton
                : messages.auth.signingInButton
              : isSignup
                ? messages.auth.createAccountButton
                : messages.auth.signInButton}
          </button>
        </form>

        {hasAnyOAuth ? (
          <div className="mt-6">
            <div className="relative flex items-center">
              <div className="flex-grow border-t border-[#E2E8F0]" />
              <span className="mx-3 shrink-0 text-xs font-medium uppercase tracking-wider text-[#64748B]">
                {messages.auth.orContinueWith}
              </span>
              <div className="flex-grow border-t border-[#E2E8F0]" />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5">
              {providers.google ? (
                <button
                  type="button"
                  onClick={() => handleSocialSignIn('google')}
                  disabled={submitting || socialPending !== null}
                  className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <GoogleIcon />
                  {socialPending === 'google'
                    ? messages.auth.connectingGoogle
                    : messages.auth.continueWithGoogle}
                </button>
              ) : null}

              {providers.github ? (
                <button
                  type="button"
                  onClick={() => handleSocialSignIn('github')}
                  disabled={submitting || socialPending !== null}
                  className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <GitHubIcon />
                  {socialPending === 'github'
                    ? messages.auth.connectingGithub
                    : messages.auth.continueWithGithub}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mt-6 border-t border-[#E2E8F0] pt-5 text-center text-sm text-[#64748B]">
          {isSignup ? (
            <>
              {messages.auth.alreadyHaveAccount}{' '}
              <Link
                href={altHref}
                className="font-semibold text-[#0F172A] underline decoration-[#10B981] decoration-2 underline-offset-4 hover:text-slate-700"
              >
                {messages.auth.signInLink}
              </Link>
            </>
          ) : (
            <>
              {messages.auth.dontHaveAccount}{' '}
              <Link
                href={altHref}
                className="font-semibold text-[#0F172A] underline decoration-[#10B981] decoration-2 underline-offset-4 hover:text-slate-700"
              >
                {messages.auth.signUpLink}
              </Link>
            </>
          )}
        </div>
      </div>

      <p className="mt-5 text-center text-xs text-[#64748B]">
        {messages.auth.privacyFooter}
      </p>
    </div>
  );
}
