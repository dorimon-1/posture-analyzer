import type { NextConfig } from 'next';

export interface SecurityHeader {
  key: string;
  value: string;
}

export function getSecurityHeaders(): SecurityHeader[] {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self' data: blob: https://vercel.com https://*.vercel-storage.com https://*.blob.vercel-storage.com https://*.private.blob.vercel-storage.com https://storage.googleapis.com https://huggingface.co https://*.hf.co",
    "img-src 'self' data: blob: https://*.blob.vercel-storage.com https://*.private.blob.vercel-storage.com",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  return [
    {
      key: 'Content-Security-Policy',
      value: csp,
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
  ];
}

const nextConfig: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite'],
  outputFileTracingExcludes: {
    '*': ['./public/mediapipe/**'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: getSecurityHeaders(),
      },
      {
        source: '/mediapipe/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
