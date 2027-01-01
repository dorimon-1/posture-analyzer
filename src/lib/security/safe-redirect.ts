const BLOCKED_REDIRECT_SCHEMES = new Set([
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
  'blob:',
  'about:',
  'filesystem:',
]);

const CUSTOM_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:$/i;

export function isSafeClientRedirectUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Reject ASCII control characters (prevents scheme obfuscation via embedded newlines/tabs)
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  // Allow safe same-origin relative paths (reject protocol-relative // and /\)
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (BLOCKED_REDIRECT_SCHEMES.has(protocol)) {
    return false;
  }

  return CUSTOM_SCHEME_PATTERN.test(protocol);
}

export function safeWindowAssign(
  url: string,
  assign?: (target: string) => void,
): boolean {
  if (!isSafeClientRedirectUrl(url)) {
    return false;
  }
  const target = url.trim();
  if (assign) {
    assign(target);
    return true;
  }
  if (typeof window !== 'undefined') {
    window.location.assign(target);
    return true;
  }
  return false;
}
