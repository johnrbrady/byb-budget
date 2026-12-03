import { decideNavigation } from './navigation';

const server = 'https://byb.example.ts.net';

test('stays inside the app for the budget origin, blobs, and about:blank', () => {
  expect(decideNavigation(server, server)).toBe('allow');
  expect(decideNavigation(`${server}/reports`, server)).toBe('allow');
  expect(decideNavigation('about:blank', server)).toBe('allow');
  expect(decideNavigation('blob:https://byb.example.ts.net/123', server)).toBe('allow');
});

test('sends other websites, mail, phone, and cleartext http to the system browser', () => {
  expect(decideNavigation('https://example.com/help', server)).toBe('external');
  expect(decideNavigation('mailto:owner@example.com', server)).toBe('external');
  expect(decideNavigation('tel:+61390000000', server)).toBe('external');
  expect(decideNavigation('http://byb.example.ts.net', server)).toBe('external');
  expect(decideNavigation('http://example.com', server)).toBe('external');
});

test('drops script and file schemes, blocks cleartext subframes, and allows https subframes', () => {
  expect(decideNavigation('javascript:alert(1)', server)).toBe('block');
  expect(decideNavigation('vbscript:msgbox(1)', server)).toBe('block');
  expect(decideNavigation('file:///etc/passwd', server)).toBe('block');
  expect(decideNavigation('http://cdn.example/x.js', server, false)).toBe('block');
  expect(decideNavigation('https://cdn.example/frame', server, false)).toBe('allow');
});

test('blocks an unparseable URL', () => {
  expect(decideNavigation('http://[', server)).toBe('block');
});
