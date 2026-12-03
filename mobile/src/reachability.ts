export type ProbeResult = { ok: true } | { ok: false; reason: 'unreachable' | 'insecure-redirect' };

export type ProbeResponse = { url?: string };

export type ProbeInit = {
  method: 'GET';
  signal: AbortSignal;
  redirect: 'follow';
  cache: 'no-store';
  credentials: 'omit';
  headers: { Accept: string };
};

export type ProbeFetch = (url: string, init: ProbeInit) => Promise<ProbeResponse>;

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * Any HTTP response means the server answered, including a login page.
 * A network failure, a timeout, or a redirect onto http:// means the budget
 * must not be shown. The WebView is not mounted until this succeeds.
 */
export async function probeServer(url: string, fetchImpl: ProbeFetch, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'text/html' },
    });
    if (response.url && response.url.startsWith('http://')) return { ok: false, reason: 'insecure-redirect' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}
