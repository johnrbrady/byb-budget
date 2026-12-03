import { probeServer, type ProbeFetch } from './reachability';

test('treats any https response as the server being up', async () => {
  const fetchImpl: ProbeFetch = async () => ({ url: 'https://byb.example.ts.net/' });
  await expect(probeServer('https://byb.example.ts.net', fetchImpl)).resolves.toEqual({ ok: true });
});

test('treats a redirect onto http as a failure', async () => {
  const fetchImpl: ProbeFetch = async () => ({ url: 'http://byb.example.ts.net/' });
  await expect(probeServer('https://byb.example.ts.net', fetchImpl)).resolves.toEqual({
    ok: false,
    reason: 'insecure-redirect',
  });
});

test('treats a thrown request as unreachable', async () => {
  const fetchImpl: ProbeFetch = async () => {
    throw new Error('offline');
  };
  await expect(probeServer('https://byb.example.ts.net', fetchImpl)).resolves.toEqual({
    ok: false,
    reason: 'unreachable',
  });
});

test('aborts a request that never returns', async () => {
  const fetchImpl: ProbeFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  await expect(probeServer('https://byb.example.ts.net', fetchImpl, 20)).resolves.toEqual({
    ok: false,
    reason: 'unreachable',
  });
});
