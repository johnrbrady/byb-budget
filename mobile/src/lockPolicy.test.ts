import { BACKGROUND_LOCK_MS, lockStatusMessage, shouldRelock } from './lockPolicy';

test('the background timeout is thirty seconds', () => {
  expect(BACKGROUND_LOCK_MS).toBe(30_000);
});

test('relocks only after the timeout, and not when the lock is off', () => {
  const start = 1_000_000;
  expect(shouldRelock(true, start, start + BACKGROUND_LOCK_MS - 1)).toBe(false);
  expect(shouldRelock(true, start, start + BACKGROUND_LOCK_MS)).toBe(true);
  expect(shouldRelock(false, start, start + BACKGROUND_LOCK_MS)).toBe(false);
  expect(shouldRelock(true, null, start)).toBe(false);
});

test('relocks when the clock jumps backwards', () => {
  expect(shouldRelock(true, 5_000, 4_000)).toBe(true);
});

test('explains a missing lock and a passcode fallback', () => {
  expect(lockStatusMessage('biometrics')).toBeNull();
  expect(lockStatusMessage('passcode')).toContain('passcode');
  expect(lockStatusMessage('none')).toContain('passcode');
  expect(lockStatusMessage('none')).not.toContain('http://');
});
