'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Menu, X } from 'lucide-react';
import { useI18n } from '@/components/i18n/I18nProvider';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';
import { authClient } from '@/lib/auth-client';
import type { SessionUser } from '@/lib/session';

export interface AppHeaderProps {
  user: SessionUser;
}

interface NavItem {
  key: 'dashboard' | 'newAssessment' | 'compare' | 'aiAgents';
  href: string;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    key: 'dashboard',
    href: '/',
    isActive: (pathname) => pathname === '/',
  },
  {
    key: 'newAssessment',
    href: '/assessments/new',
    isActive: (pathname) => pathname === '/assessments/new' || pathname.startsWith('/assessments/new/'),
  },
  {
    key: 'compare',
    href: '/compare',
    isActive: (pathname) => pathname === '/compare' || pathname.startsWith('/compare/'),
  },
  {
    key: 'aiAgents',
    href: '/settings',
    isActive: (pathname) => pathname === '/settings' || pathname.startsWith('/settings/'),
  },
];

function getUserInitials(user: SessionUser): string {
  const source = (user.name || user.email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function PostureCheckLogo({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#0F172A" />
      <line
        x1="16"
        y1="5"
        x2="16"
        y2="27"
        stroke="#10B981"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeDasharray="2.5 2.5"
      />
      <line x1="9" y1="12" x2="23" y2="12" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      <line x1="11" y1="20" x2="21" y2="20" stroke="#CBD5E1" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="16" cy="7.5" r="2" fill="#FFFFFF" />
      <circle cx="16" cy="12" r="2.2" fill="#10B981" stroke="#0F172A" strokeWidth="1" />
      <circle cx="16" cy="20" r="1.8" fill="#D98A16" />
    </svg>
  );
}

export function AppHeader({ user }: AppHeaderProps) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { messages } = useI18n();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const initials = getUserInitials(user);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authClient.signOut();
    } finally {
      setSigningOut(false);
      setMobileMenuOpen(false);
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <Link
            href="/"
            className="group flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2"
          >
            <PostureCheckLogo />
            <div className="flex flex-col leading-none">
              <span className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
                {messages.common.appName}
              </span>
              <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
                {messages.common.appSubtitle}
              </span>
            </div>
          </Link>

          <nav aria-label={messages.nav.primaryNav} className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const active = item.isActive(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={
                    active
                      ? 'relative inline-flex items-center gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-sm font-semibold text-[#0F172A] ring-1 ring-inset ring-[#E2E8F0]'
                      : 'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[#10B981]"
                    />
                  )}
                  {messages.nav[item.key]}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <Link
            href="/assessments/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2"
          >
            {messages.common.newAssessmentPlus}
          </Link>

          <div aria-hidden="true" className="h-6 w-px bg-[#E2E8F0]" />

          <LanguageSwitcher />

          <div aria-hidden="true" className="h-6 w-px bg-[#E2E8F0]" />

          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]"
            >
              {initials}
            </div>
            <div className="hidden max-w-[180px] leading-tight lg:block">
              {user.name ? (
                <p className="truncate text-xs font-semibold text-[#0F172A]">{user.name}</p>
              ) : null}
              <p className="truncate text-[11px] text-[#64748B]">{user.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5 text-[#64748B] rtl:scale-x-[-1]" aria-hidden="true" />
            {signingOut ? messages.nav.signingOut : messages.nav.signOut}
          </button>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <LanguageSwitcher compact />
          <Link
            href="/assessments/new"
            className="inline-flex items-center rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-slate-800"
          >
            {messages.common.newShort}
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={messages.nav.toggleMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileMenuOpen ? (
        <div
          id="mobile-nav-menu"
          data-testid="mobile-nav-menu"
          className="border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 pb-4 pt-3 md:hidden"
        >
          <nav aria-label={messages.nav.mobileNav} className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = item.isActive(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={
                    active
                      ? 'flex items-center justify-between rounded-lg bg-[#F8FAFC] px-3 py-2.5 text-sm font-semibold text-[#0F172A] ring-1 ring-inset ring-[#E2E8F0]'
                      : 'flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }
                >
                  <span>{messages.nav[item.key]}</span>
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-[#10B981]"
                    />
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-[#E2E8F0] pt-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]"
                >
                  {initials}
                </div>
                <div className="min-w-0 leading-tight">
                  {user.name ? (
                    <p className="truncate text-sm font-semibold text-[#0F172A]">{user.name}</p>
                  ) : null}
                  <p className="truncate text-xs text-[#64748B]">{user.email}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5 text-[#64748B] rtl:scale-x-[-1]" aria-hidden="true" />
                {signingOut ? messages.nav.signingOut : messages.nav.signOut}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
