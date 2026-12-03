export type NavDecision = 'allow' | 'external' | 'block';

/** Loaded inside the WebView. Script schemes are not in this set. */
const IN_APP_PROTOCOLS = new Set(['about:', 'blob:', 'data:']);

/** Handed to the system. http is never loaded in the WebView itself. */
const EXTERNAL_PROTOCOLS = new Set(['mailto:', 'tel:', 'sms:']);

/**
 * Decide what a WebView navigation may do.
 *
 * Same-origin https stays in the app (the budget, its login, and in-app
 * routes). Cleartext http is never loaded in the WebView. Other https
 * sites, mailto, tel, and sms open in the system apps. Everything else,
 * including javascript: and vbscript:, is dropped.
 * Subframes may load https (the page's own embeds) but not http.
 */
export function decideNavigation(requestUrl: string, serverUrl: string, isTopFrame = true): NavDecision {
  let request: URL;
  let server: URL;
  try {
    request = new URL(requestUrl);
    server = new URL(serverUrl);
  } catch {
    return 'block';
  }

  if (IN_APP_PROTOCOLS.has(request.protocol)) return 'allow';
  if (request.protocol === 'http:') return isTopFrame ? 'external' : 'block';
  if (request.protocol === 'https:' && request.origin === server.origin) return 'allow';
  if (!isTopFrame && request.protocol === 'https:') return 'allow';
  if (request.protocol === 'https:' || EXTERNAL_PROTOCOLS.has(request.protocol)) return 'external';
  return 'block';
}
