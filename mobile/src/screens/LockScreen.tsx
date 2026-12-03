import { useEffect, useRef, useState } from 'react';

import { readLockCapability, unlockWithDevice } from '../deviceLock';
import { type Palette } from '../theme';
import { Body, PrimaryButton, Screen, Title } from '../ui';

export function LockScreen({ colors, onUnlock }: { colors: Palette; onUnlock: () => void }) {
  const [ready, setReady] = useState(false);
  const prompted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const capability = await readLockCapability().catch(() => 'none' as const);
      if (cancelled) return;
      if (capability === 'none') {
        onUnlock();
        return;
      }
      setReady(true);
      if (prompted.current) return;
      prompted.current = true;
      const ok = await unlockWithDevice();
      if (!cancelled && ok) onUnlock();
    })().catch(() => {
      if (!cancelled) onUnlock();
    });
    return () => {
      cancelled = true;
    };
  }, [onUnlock]);

  async function unlock() {
    const ok = await unlockWithDevice();
    if (ok) onUnlock();
  }

  return (
    <Screen colors={colors}>
      <Title colors={colors}>BYB Budget</Title>
      <Body colors={colors}>
        {ready ? 'Unlock with Face ID, fingerprint, or the device passcode.' : 'Checking the phone lock…'}
      </Body>
      {ready ? <PrimaryButton label="Unlock" onPress={() => void unlock()} colors={colors} testID="unlock" /> : null}
    </Screen>
  );
}
