import * as LocalAuthentication from 'expo-local-authentication';

import { type LockCapability } from './lockPolicy';

export async function readLockCapability(): Promise<LockCapability> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (
    level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG ||
    level === LocalAuthentication.SecurityLevel.BIOMETRIC_WEAK
  ) {
    return 'biometrics';
  }
  if (level === LocalAuthentication.SecurityLevel.SECRET) return 'passcode';
  return 'none';
}

/** Face ID when it is enrolled, otherwise the device passcode. */
export async function unlockWithDevice(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Unlock BYB Budget',
    cancelLabel: 'Cancel',
    fallbackLabel: 'Use passcode',
    disableDeviceFallback: false,
  });
  return result.success;
}
