import { HTTP_REJECTED_MESSAGE, parseServerUrl, serverHost } from './serverUrl';

test('keeps an https origin and drops a trailing slash and hash', () => {
  expect(parseServerUrl('  https://byb.example.ts.net/  ')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net',
    host: 'byb.example.ts.net',
  });
  expect(parseServerUrl('https://byb.example.ts.net/#/home')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net',
    host: 'byb.example.ts.net',
  });
});

test('treats a host with no scheme as https, including a port', () => {
  expect(parseServerUrl('byb.example.ts.net')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net',
    host: 'byb.example.ts.net',
  });
  expect(parseServerUrl('byb.example.ts.net:8443')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net:8443',
    host: 'byb.example.ts.net:8443',
  });
  expect(parseServerUrl('localhost:3001')).toEqual({
    ok: true,
    url: 'https://localhost:3001',
    host: 'localhost:3001',
  });
  expect(parseServerUrl('byb.example.ts.net:8443/budget')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net:8443/budget',
    host: 'byb.example.ts.net:8443',
  });
});

test('keeps a port, a path, and a query', () => {
  expect(parseServerUrl('https://byb.example.ts.net:8443/budget/?x=1')).toEqual({
    ok: true,
    url: 'https://byb.example.ts.net:8443/budget?x=1',
    host: 'byb.example.ts.net:8443',
  });
});

test('refuses cleartext http with a message that names http://', () => {
  for (const value of ['http://byb.example.ts.net', 'HTTP://byb.example.ts.net', 'http://192.168.1.5:3001']) {
    const parsed = parseServerUrl(value);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.message).toBe(HTTP_REJECTED_MESSAGE);
      expect(parsed.message).toContain('http://');
      expect(parsed.message).toContain('HTTPS');
    }
  }
});

test('refuses other schemes, credentials, and empty input', () => {
  expect(parseServerUrl('').ok).toBe(false);
  expect(parseServerUrl('   ').ok).toBe(false);
  expect(parseServerUrl('javascript:alert(1)').ok).toBe(false);
  expect(parseServerUrl('ftp://files.example').ok).toBe(false);
  expect(parseServerUrl('file:///etc/passwd').ok).toBe(false);
  const creds = parseServerUrl('https://user:secret@byb.example.ts.net');
  expect(creds.ok).toBe(false);
  if (!creds.ok) expect(creds.message).toContain('password');
  expect(parseServerUrl('https://').ok).toBe(false);
  expect(parseServerUrl('x'.repeat(2049)).ok).toBe(false);
});

test('serverHost does not throw on a bad value', () => {
  expect(serverHost('https://byb.example.ts.net:443')).toBe('byb.example.ts.net');
  expect(serverHost('not a url')).toBe('the server');
});
