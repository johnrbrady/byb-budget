import { isFatalLoadError } from './loadError';

const server = 'https://byb.example.ts.net';

test('a failed load of the budget is fatal', () => {
  expect(isFatalLoadError({ code: -1009, description: 'The Internet connection appears to be offline.', url: server }, server)).toBe(true);
  expect(isFatalLoadError({ code: -1200, description: 'A TLS error occurred.', url: server }, server)).toBe(true);
});

test('cancelled navigations and links handed to the system browser are not fatal', () => {
  expect(isFatalLoadError({ code: -999, description: 'cancelled', url: server }, server)).toBe(false);
  expect(isFatalLoadError({ description: 'net::ERR_ABORTED', url: server }, server)).toBe(false);
  expect(isFatalLoadError({ code: -1009, description: 'offline', url: 'https://example.com' }, server)).toBe(false);
  expect(isFatalLoadError({ code: -1009, description: 'offline', url: 'http://byb.example.ts.net' }, server)).toBe(false);
});
