/** How long the app may stay in the background before Face ID or the passcode is required again. */
export const BACKGROUND_LOCK_MS = 30_000;

export type LockCapability = 'biometrics' | 'passcode' | 'none';

/**
 * True when a return to the foreground should ask to unlock.
 * A null timestamp is not a return from background (Face ID itself only
 * passes through `inactive`), so it does not lock.
 */
export function shouldRelock(lockEnabled: boolean, backgroundedAt: number | null, now: number): boolean {
  if (!lockEnabled || backgroundedAt == null) return false;
  if (now < backgroundedAt) return true;
  return now - backgroundedAt >= BACKGROUND_LOCK_MS;
}

export function lockStatusMessage(capability: LockCapability): string | null {
  if (capability === 'none') {
    return 'This phone has no Face ID, fingerprint, or device passcode, so the lock cannot turn on. Add a passcode in Settings, then reopen BYB.';
  }
  if (capability === 'passcode') {
    return 'No Face ID or fingerprint is set up. BYB will ask for the device passcode.';
  }
  return null;
}
