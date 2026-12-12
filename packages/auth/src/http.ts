export const SESSION_COOKIE = 'fpa_session';

/** True if the text contains any ASCII control character (0-31 or 127). */
export function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

/** HttpOnly (script cannot read it), SameSite=Lax (not sent on cross-site POSTs), Secure in production. */
export function sessionCookie(token: string, opts: { secure: boolean; maxAgeSec: number }): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${opts.maxAgeSec}`,
    ...(opts.secure ? ['Secure'] : []),
  ].join('; ');
}
export const clearedCookie = (secure: boolean): string =>
  [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    ...(secure ? ['Secure'] : []),
  ].join('; ');

export function parseCookies(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

/** Only same-site relative paths, so a login link cannot redirect a user to another website. */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.startsWith('/\\') ||
    hasControlChars(next)
  )
    return fallback;
  if (next.startsWith('/login')) return fallback;
  return next;
}

/**
 * CSRF defence for state-changing requests. Browsers send Origin (or Sec-Fetch-Site) on cross-site posts;
 * if either shows another site, refuse. Requests with neither header are non-browser clients and are
 * protected by the session cookie requirement instead.
 */
export function isSameOrigin(h: {
  origin?: string | null;
  host?: string | null;
  forwardedHost?: string | null;
  secFetchSite?: string | null;
}): boolean {
  const host = (h.forwardedHost ?? h.host ?? '').split(',')[0]?.trim().toLowerCase();
  if (h.origin) {
    try {
      return host !== '' && new URL(h.origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  if (h.secFetchSite) return h.secFetchSite === 'same-origin' || h.secFetchSite === 'none';
  return true;
}
