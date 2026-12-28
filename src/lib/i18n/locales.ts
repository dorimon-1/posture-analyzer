import type { DeviationId, Severity, ViewType } from '@/lib/posture/types';
import { en, type Messages } from './en';
import { he } from './he';

export const SUPPORTED_LOCALES = ['en', 'he'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type Direction = 'ltr' | 'rtl';
export type ScoreBand = 'green' | 'amber' | 'red';

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE_NAME = 'posturecheck_locale';
export const LOCALE_STORAGE_KEY = 'posturecheck_locale';

export interface LocaleMetadata {
  readonly code: Locale;
  readonly label: string;
  readonly nativeLabel: string;
  readonly shortLabel: string;
  readonly dir: Direction;
  readonly speechLang: string;
  readonly intlLocale: string;
}

export const LOCALE_METADATA: Record<Locale, LocaleMetadata> = {
  en: {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    shortLabel: 'EN',
    dir: 'ltr',
    speechLang: 'en-US',
    intlLocale: 'en-US',
  },
  he: {
    code: 'he',
    label: 'Hebrew',
    nativeLabel: 'עברית',
    shortLabel: 'עב',
    dir: 'rtl',
    speechLang: 'he-IL',
    intlLocale: 'he-IL',
  },
};

const MESSAGES_BY_LOCALE: Record<Locale, Messages> = {
  en,
  he,
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function resolveLocale(value: string | null | undefined): Locale {
  if (!value) return DEFAULT_LOCALE;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return DEFAULT_LOCALE;
  if (isLocale(normalized)) return normalized;

  // Handle BCP-47 / Accept-Language style prefixes (e.g. "he-IL", "iw-IL", "en-US")
  const primary = normalized.split(/[-_,;]/)[0]?.trim();
  if (primary === 'he' || primary === 'iw') return 'he';
  if (primary === 'en') return 'en';

  return DEFAULT_LOCALE;
}

export function getDirection(locale: Locale): Direction {
  return LOCALE_METADATA[locale].dir;
}

export function getMessages(locale: Locale): Messages {
  return MESSAGES_BY_LOCALE[locale] ?? en;
}

export function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return String(params[key]);
    }
    return match;
  });
}

export function formatLocalizedDate(
  value: string | Date,
  locale: Locale,
  opts?: Intl.DateTimeFormatOptions,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return getMessages(locale).common.notAvailable;
  }
  const formatOptions: Intl.DateTimeFormatOptions = opts ?? {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  };
  return new Intl.DateTimeFormat(LOCALE_METADATA[locale].intlLocale, formatOptions).format(date);
}

export function getLocalizedViewLabel(
  view: ViewType,
  locale: Locale,
  variant: 'short' | 'display' = 'short',
): string {
  return getMessages(locale).posture.views[variant][view];
}

export function getLocalizedSeverityLabel(severity: Severity, locale: Locale): string {
  return getMessages(locale).posture.severities[severity];
}

export function getLocalizedScoreBandLabel(band: ScoreBand, locale: Locale): string {
  return getMessages(locale).posture.scoreBands[band];
}

export function getLocalizedDeviationTitle(
  id: DeviationId,
  direction: string,
  locale: Locale,
): string {
  const titles = getMessages(locale).posture.deviationTitles;

  if (id === 'knee_alignment') {
    if (direction === 'varus' || direction === 'varus_left' || direction === 'varus_right') {
      return titles.knee_alignment_varus;
    }
    if (direction === 'valgus' || direction === 'valgus_left' || direction === 'valgus_right') {
      return titles.knee_alignment_valgus;
    }
    if (direction === 'asymmetric') {
      return titles.knee_alignment_asymmetric;
    }
    return titles.knee_alignment;
  }

  if (id === 'swayback_posture' && direction === 'posterior_pelvic_shift') {
    return titles.swayback_posterior;
  }

  return titles[id];
}

export function getLocalizedFindingText(
  id: DeviationId,
  direction: string,
  locale: Locale,
  fallbackText?: string,
): string {
  const findings = getMessages(locale).posture.findings as Record<string, string>;
  const key = `${id}:${direction}`;
  if (Object.prototype.hasOwnProperty.call(findings, key)) {
    return findings[key];
  }
  return fallbackText ?? '';
}

export interface LocalizedEducationalCopy {
  readonly effects: readonly string[];
  readonly causes: readonly string[];
}

export function getLocalizedEducationalCopy(
  id: DeviationId,
  direction: string,
  locale: Locale,
): LocalizedEducationalCopy {
  const copyMap = getMessages(locale).posture.educationalCopy as Record<
    string,
    LocalizedEducationalCopy
  >;

  if (id === 'knee_alignment') {
    if (direction === 'valgus' || direction === 'valgus_left' || direction === 'valgus_right') {
      return copyMap['knee_alignment:valgus'];
    }
    if (direction === 'asymmetric') {
      return copyMap['knee_alignment:asymmetric'];
    }
  }

  const exactKey = `${id}:${direction}`;
  if (Object.prototype.hasOwnProperty.call(copyMap, exactKey)) {
    return copyMap[exactKey];
  }

  return copyMap[id];
}

export type { Messages };
