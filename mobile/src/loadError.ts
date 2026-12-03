import { decideNavigation } from './navigation';

export type LoadErrorInput = {
  code?: number;
  description?: string;
  url?: string;
};

/**
 * WebView reports a failure for navigations we deliberately cancelled
 * (NSURLErrorCancelled -999, Chromium ERR_ABORTED) and for links handed to
 * the system browser. Those are not "the server is down".
 */
export function isFatalLoadError(input: LoadErrorInput, serverUrl: string): boolean {
  if (input.code === -999) return false;
  const description = (input.description ?? '').toLowerCase();
  if (description.includes('err_aborted') || description.includes('cancelled') || description.includes('canceled')) {
    return false;
  }
  if (input.url && decideNavigation(input.url, serverUrl) !== 'allow') return false;
  return true;
}
