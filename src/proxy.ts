import { NextRequest, NextResponse } from 'next/server';
import type { ProxyConfig } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

export function proxy(request: NextRequest): NextResponse {
  const sessionCookie = getSessionCookie(request);
  if (!sessionCookie) {
    const loginUrl = request.nextUrl.clone();
    const originalPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    if (originalPath && originalPath !== '/') {
      loginUrl.searchParams.set('next', originalPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config: ProxyConfig = {
  matcher: ['/', '/assessments/:path*', '/compare', '/settings', '/settings/:path*'],
};
