export type NavDecision = 'allow' | 'external' | 'block';

/**
 * Decide what a WebView navigation may do.
 *
 * Same-origin https stays in the app (the budget, its login, and in-app
 * routes). Cleartext http is never loaded in the WebView. Other websites,
 * mailto, and tel open in the system browser. javascript: is dropped.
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

  if (request.protocol === 'javascript:') return 'block';
  if (request.protocol === 'about:' || request.protocol === 'blob:' || request.protocol === 'data:') return 'allow';
  if (request.protocol === 'http:') return isTopFrame ? 'external' : 'block';
  if (request.protocol === 'https:' && request.origin === server.origin) return 'allow';
  if (!isTopFrame && request.protocol === 'https:') return 'allow';
  return 'external';
}
