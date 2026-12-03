import * as SecureStore from 'expo-secure-store';

export const SERVER_URL_KEY = 'byb.serverUrl';
export const LOCK_ENABLED_KEY = 'byb.lockEnabled';

export const LOAD_FAILED_MESSAGE =
  'BYB could not read the saved address from this phone’s secure storage. Enter it again.';

export const SAVE_FAILED_MESSAGE =
  'The phone could not save that in secure storage. Try again.';

/**
 * This device only, and only while it is unlocked. The address is not copied
 * into an iCloud backup. Authentication is our own lock screen, so reading
 * the address does not raise a second Face ID prompt.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export type StoredSettings = {
  serverUrl: string | null;
  lockEnabled: boolean;
};

export async function loadSettings(): Promise<StoredSettings> {
  const [serverUrl, lock] = await Promise.all([
    SecureStore.getItemAsync(SERVER_URL_KEY, OPTIONS),
    SecureStore.getItemAsync(LOCK_ENABLED_KEY, OPTIONS),
  ]);
  return {
    serverUrl: serverUrl && serverUrl.length > 0 ? serverUrl : null,
    // Absent means on. The lock is part of the shell unless the owner turns it off.
    lockEnabled: lock !== '0',
  };
}

export async function saveServerUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(SERVER_URL_KEY, url, OPTIONS);
}

export async function saveLockEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(LOCK_ENABLED_KEY, enabled ? '1' : '0', OPTIONS);
}
