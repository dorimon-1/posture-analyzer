'use client';

import { LOCALE_METADATA, SUPPORTED_LOCALES } from '@/lib/i18n/locales';
import { useI18n } from './I18nProvider';

export interface LanguageSwitcherProps {
  compact?: boolean;
  className?: string;
}

export function LanguageSwitcher({ compact = false, className = '' }: LanguageSwitcherProps) {
  const { locale, messages, setLocale } = useI18n();

  return (
    <div
      role="group"
      dir="ltr"
      aria-label={messages.common.switchLanguage}
      className={`inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 ${className}`.trim()}
    >
      {SUPPORTED_LOCALES.map((code) => {
        const meta = LOCALE_METADATA[code];
        const isActive = locale === code;
        return (
          <button
            key={code}
            type="button"
            lang={meta.code}
            title={meta.nativeLabel}
            aria-pressed={isActive}
            data-locale={code}
            onClick={() => setLocale(code)}
            className={`${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
            } rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] ${
              isActive
                ? 'bg-[#0F172A] font-semibold text-[#FFFFFF] shadow-2xs'
                : 'font-medium text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            {meta.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
