import { NextRequest, NextResponse } from 'next/server';
import type { ProxyConfig } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import { buildContentSecurityPolicy, generateCspNonce } from '@/lib/security/csp';

function isProtectedPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/compare' ||
    pathname.startsWith('/compare/') ||
    pathname === '/assessments' ||
    pathname.startsWith('/assessments/') ||
    pathname === '/settings' ||
    pathname.startsWith('/settings/')
  );
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const nonce = generateCspNonce();
  const csp = buildContentSecurityPolicy({ nonce });

  if (isProtectedPath(pathname)) {
    const sessionCookie = getSessionCookie(request);
    if (!sessionCookie) {
      const loginUrl = request.nextUrl.clone();
      const originalPath = `${pathname}${request.nextUrl.search}`;
      loginUrl.pathname = '/login';
      loginUrl.search = '';
      if (originalPath && originalPath !== '/') {
        loginUrl.searchParams.set('next', originalPath);
      }
      const redirectResponse = NextResponse.redirect(loginUrl);
      redirectResponse.headers.set('Content-Security-Policy', csp);
      return redirectResponse;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set('Content-Security-Policy', csp);

  if (pathname === '/oauth/consent' || pathname.startsWith('/oauth/consent/')) {
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('Cache-Control', 'no-store');
  } else if (pathname === '/settings' || pathname.startsWith('/settings/')) {
    response.headers.set('Cache-Control', 'no-store');
  }

  return response;
}

export const config: ProxyConfig = {
  matcher: [
    '/((?!api/|_next/static|_next/image|mediapipe/|\\.well-known/|favicon\\.ico).*)',
  ],
};
