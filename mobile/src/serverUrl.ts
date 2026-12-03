/** Shown when the address uses cleartext HTTP. The shell never loads it. */
export const HTTP_REJECTED_MESSAGE =
  'BYB Budget only connects over HTTPS. Use an https:// address — Tailscale Serve provides one. An http:// address is refused.';

const OTHER_SCHEME_MESSAGE = 'Enter an https:// address. Other schemes are not accepted.';
const MAX_LENGTH = 2048;

export type ParsedServerUrl =
  | { ok: true; url: string; host: string }
  | { ok: false; message: string };

/**
 * Accept an https URL for the BYB server. A missing scheme is treated as
 * https. http:// is refused with HTTP_REJECTED_MESSAGE. Credentials in the
 * URL are refused so a password is never written into secure storage.
 */
export function parseServerUrl(input: string): ParsedServerUrl {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, message: 'Enter the BYB server address.' };
  if (trimmed.length > MAX_LENGTH) return { ok: false, message: 'That address is too long.' };
  if (/^http:/i.test(trimmed)) return { ok: false, message: HTTP_REJECTED_MESSAGE };

  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) candidate = `https://${candidate}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, message: 'That address is not a valid URL.' };
  }

  if (url.protocol === 'http:') return { ok: false, message: HTTP_REJECTED_MESSAGE };
  if (url.protocol !== 'https:') return { ok: false, message: OTHER_SCHEME_MESSAGE };
  if (url.username || url.password) {
    return { ok: false, message: 'Remove the username and password from the address. Sign in inside BYB.' };
  }
  if (!url.hostname) return { ok: false, message: 'That address has no host name.' };

  url.hash = '';
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  const stored = url.pathname === '/' && !url.search ? url.origin : url.toString();
  return { ok: true, url: stored, host: url.host };
}

export function serverHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'the server';
  }
}
