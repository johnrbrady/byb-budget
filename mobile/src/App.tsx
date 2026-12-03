import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, StyleSheet, useColorScheme, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { readLockCapability } from './deviceLock';
import { type LockCapability, shouldRelock } from './lockPolicy';
import { probeServer } from './reachability';
import { BudgetWebView } from './screens/BudgetWebView';
import { LockScreen } from './screens/LockScreen';
import { OfflineScreen } from './screens/OfflineScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SetupScreen } from './screens/SetupScreen';
import { LOAD_FAILED_MESSAGE, loadSettings, saveLockEnabled, saveServerUrl } from './storage';
import { palette } from './theme';
import { Opening } from './ui';

type Reach = 'checking' | 'ok' | 'unreachable' | 'insecure-redirect';

export function App() {
  const scheme = useColorScheme();
  const colors = palette(scheme);
  const [booting, setBooting] = useState(true);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [lockEnabled, setLockEnabled] = useState(true);
  const [capability, setCapability] = useState<LockCapability | 'unknown'>('unknown');
  const [unlocked, setUnlocked] = useState(false);
  const [reach, setReach] = useState<Reach>('checking');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await loadSettings();
        if (cancelled) return;
        setServerUrl(stored.serverUrl);
        setLockEnabled(stored.lockEnabled);
        if (!stored.lockEnabled) setUnlocked(true);
      } catch {
        if (!cancelled) setStorageNotice(LOAD_FAILED_MESSAGE);
      } finally {
        if (!cancelled) setBooting(false);
      }
      try {
        const next = await readLockCapability();
        if (!cancelled) setCapability(next);
      } catch {
        if (!cancelled) setCapability('none');
      }
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (booting) return;
    if (serverUrl && lockEnabled && capability === 'unknown') return;
    SplashScreen.hideAsync().catch(() => undefined);
  }, [booting, capability, lockEnabled, serverUrl]);

  const sessionOpen = !lockEnabled || capability === 'none' || unlocked;

  useEffect(() => {
    if (!serverUrl || !sessionOpen || reach !== 'checking') return undefined;
    let cancelled = false;
    probeServer(serverUrl, fetch).then((result) => {
      if (cancelled) return;
      if (result.ok) setReach('ok');
      else setReach(result.reason);
    });
    return () => {
      cancelled = true;
    };
  }, [reach, serverUrl, sessionOpen]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundedAt.current = Date.now();
        return;
      }
      // Face ID and Control Centre go inactive → active and never background.
      // Only a real background timestamp can require the lock again.
      if (next !== 'active') return;
      const stamp = backgroundedAt.current;
      if (stamp == null) return;
      backgroundedAt.current = null;
      if (!lockEnabled || !serverUrl) return;
      if (!shouldRelock(true, stamp, Date.now())) return;
      void (async () => {
        let nextCapability: LockCapability = 'none';
        try {
          nextCapability = await readLockCapability();
        } catch {
          nextCapability = 'none';
        }
        setCapability(nextCapability);
        if (nextCapability === 'none') return;
        setSettingsOpen(false);
        setUnlocked(false);
      })();
    });
    return () => subscription.remove();
  }, [lockEnabled, serverUrl]);

  const showLock = Boolean(serverUrl) && lockEnabled && capability !== 'none' && capability !== 'unknown' && !unlocked;

  useEffect(() => {
    if (!showLock) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [showLock]);

  const onUnlock = useCallback(() => setUnlocked(true), []);

  const onSaveUrl = useCallback(async (url: string) => {
    await saveServerUrl(url);
    setServerUrl(url);
    setSettingsOpen(false);
    setReach('checking');
  }, []);

  const onLockEnabledChange = useCallback(async (enabled: boolean) => {
    await saveLockEnabled(enabled);
    setLockEnabled(enabled);
    if (!enabled) setUnlocked(true);
  }, []);

  const waiting = booting || Boolean(serverUrl && lockEnabled && capability === 'unknown');

  let screen = null;
  if (!waiting && !serverUrl) {
    screen = <SetupScreen colors={colors} notice={storageNotice} onSave={onSaveUrl} />;
  } else if (!waiting && serverUrl && !showLock && reach === 'checking') {
    screen = <Opening colors={colors} label="Opening BYB…" />;
  } else if (!waiting && serverUrl && !showLock && (reach === 'unreachable' || reach === 'insecure-redirect')) {
    screen = (
      <OfflineScreen
        colors={colors}
        serverUrl={serverUrl}
        reason={reach}
        onRetry={() => setReach('checking')}
        onChangeServer={() => setSettingsOpen(true)}
      />
    );
  } else if (!waiting && serverUrl && reach === 'ok') {
    screen = (
      <BudgetWebView
        serverUrl={serverUrl}
        colors={colors}
        onUnreachable={() => setReach('unreachable')}
        onOpenSettings={() => setSettingsOpen(true)}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={[styles.flex, { backgroundColor: colors.bg }]}>
        {screen}
        {showLock ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
            <LockScreen colors={colors} onUnlock={onUnlock} />
          </View>
        ) : null}
        <Modal visible={settingsOpen && !showLock} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSettingsOpen(false)}>
          <SafeAreaProvider>
            {serverUrl ? (
              <SettingsScreen
                colors={colors}
                serverUrl={serverUrl}
                lockEnabled={lockEnabled}
                onSaveUrl={onSaveUrl}
                onLockEnabledChange={onLockEnabledChange}
                onClose={() => setSettingsOpen(false)}
              />
            ) : null}
          </SafeAreaProvider>
        </Modal>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
