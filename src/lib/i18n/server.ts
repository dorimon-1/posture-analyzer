import { cookies } from 'next/headers';
import { DEFAULT_LOCALE, LOCALE_COOKIE_NAME, resolveLocale, type Locale } from './locales';

/**
 * Resolve the active locale on the server from the `posturecheck_locale` cookie.
 * Safely falls back to `DEFAULT_LOCALE` ('en') when called outside a Next.js
 * request context or when the cookie is unset.
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
    return resolveLocale(raw);
  } catch {
    return DEFAULT_LOCALE;
  }
}
