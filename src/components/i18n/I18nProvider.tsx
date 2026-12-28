'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { en, type Messages } from '@/lib/i18n/en';
import {
  DEFAULT_LOCALE,
  getDirection,
  getMessages,
  LOCALE_COOKIE_NAME,
  LOCALE_METADATA,
  LOCALE_STORAGE_KEY,
  resolveLocale,
  type Direction,
  type Locale,
} from '@/lib/i18n/locales';

export interface I18nContextValue {
  locale: Locale;
  dir: Direction;
  speechLang: string;
  intlLocale: string;
  messages: Messages;
  setLocale: (next: Locale) => void;
}

const DEFAULT_I18N_CONTEXT: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  dir: LOCALE_METADATA[DEFAULT_LOCALE].dir,
  speechLang: LOCALE_METADATA[DEFAULT_LOCALE].speechLang,
  intlLocale: LOCALE_METADATA[DEFAULT_LOCALE].intlLocale,
  messages: en,
  setLocale: () => {},
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_I18N_CONTEXT);

function useOptionalRouter(): ReturnType<typeof useRouter> | null {
  try {
    return useRouter();
  } catch {
    return null;
  }
}

export interface I18nProviderProps {
  initialLocale?: Locale;
  children: ReactNode;
}

export function I18nProvider({ initialLocale = DEFAULT_LOCALE, children }: I18nProviderProps) {
  const router = useOptionalRouter();
  const [locale, setLocaleState] = useState<Locale>(() => resolveLocale(initialLocale));

  useEffect(() => {
    setLocaleState(resolveLocale(initialLocale));
  }, [initialLocale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = getDirection(locale);
    }
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      const resolved = resolveLocale(next);
      setLocaleState(resolved);

      if (typeof document !== 'undefined') {
        document.cookie = `${LOCALE_COOKIE_NAME}=${resolved}; Path=/; Max-Age=31536000; SameSite=Lax`;
        document.documentElement.lang = resolved;
        document.documentElement.dir = getDirection(resolved);
      }

      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(LOCALE_STORAGE_KEY, resolved);
        }
      } catch {
        // Ignore storage errors (private mode / restricted environments)
      }

      try {
        router?.refresh();
      } catch {
        // Ignore router errors in standalone unit test environments
      }
    },
    [router],
  );

  const value = useMemo<I18nContextValue>(() => {
    const meta = LOCALE_METADATA[locale];
    return {
      locale,
      dir: meta.dir,
      speechLang: meta.speechLang,
      intlLocale: meta.intlLocale,
      messages: getMessages(locale),
      setLocale,
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
