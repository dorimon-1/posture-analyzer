export interface SecurityHeader {
  key: string;
  value: string;
}

export interface CspOptions {
  nonce?: string;
  isPreview?: boolean;
  isDev?: boolean;
}

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function buildContentSecurityPolicy(opts?: CspOptions): string {
  const isPreview = opts?.isPreview ?? process.env.VERCEL_ENV === 'preview';
  const isDev = opts?.isDev ?? process.env.NODE_ENV === 'development';
  const nonce = opts?.nonce?.trim();

  const scriptSources: string[] = ["'self'"];
  if (nonce) {
    scriptSources.push(`'nonce-${nonce}'`);
    if (isDev) {
      scriptSources.push("'unsafe-eval'");
    } else if (!isPreview) {
      scriptSources.push("'strict-dynamic'");
    }
  }
  scriptSources.push("'wasm-unsafe-eval'");
  if (isPreview) {
    scriptSources.push('https://vercel.live');
  }

  const styleSources = ["'self'", "'unsafe-inline'"];
  if (isPreview) {
    styleSources.push('https://vercel.live');
  }

  const connectSources = [
    "'self'",
    'data:',
    'blob:',
    'https://vercel.com',
    'https://*.vercel-storage.com',
    'https://*.blob.vercel-storage.com',
    'https://*.private.blob.vercel-storage.com',
    'https://storage.googleapis.com',
    'https://huggingface.co',
    'https://*.hf.co',
  ];
  if (isPreview) {
    connectSources.push('https://vercel.live', 'wss://ws-us3.pusher.com');
  }

  const imgSources = [
    "'self'",
    'data:',
    'blob:',
    'https://*.blob.vercel-storage.com',
    'https://*.private.blob.vercel-storage.com',
  ];
  if (isPreview) {
    imgSources.push('https://vercel.live', 'https://vercel.com');
  }

  const fontSources = ["'self'", 'data:'];
  if (isPreview) {
    fontSources.push('https://vercel.live', 'https://assets.vercel.com');
  }

  const frameSrc = isPreview ? 'frame-src https://vercel.live' : "frame-src 'none'";

  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    `style-src ${styleSources.join(' ')}`,
    `connect-src ${connectSources.join(' ')}`,
    `img-src ${imgSources.join(' ')}`,
    "media-src 'self' blob:",
    `font-src ${fontSources.join(' ')}`,
    frameSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function getSecurityHeaders(opts?: CspOptions): SecurityHeader[] {
  return [
    {
      key: 'Content-Security-Policy',
      value: buildContentSecurityPolicy(opts),
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(self), microphone=(), geolocation=()',
    },
  ];
}
