import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { readLockCapability } from '../deviceLock';
import { type LockCapability, lockStatusMessage } from '../lockPolicy';
import { parseServerUrl } from '../serverUrl';
import { SAVE_FAILED_MESSAGE } from '../storage';
import { type Palette } from '../theme';
import { AlertText, Body, Field, PrimaryButton, Screen, Title } from '../ui';

export function SettingsScreen({
  colors,
  serverUrl,
  lockEnabled,
  onSaveUrl,
  onLockEnabledChange,
  onClose,
}: {
  colors: Palette;
  serverUrl: string;
  lockEnabled: boolean;
  onSaveUrl: (url: string) => Promise<void>;
  onLockEnabledChange: (enabled: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(serverUrl);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [capability, setCapability] = useState<LockCapability | null>(null);

  useEffect(() => {
    let cancelled = false;
    readLockCapability()
      .then((next) => {
        if (!cancelled) setCapability(next);
      })
      .catch(() => {
        if (!cancelled) setCapability('none');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const status = capability ? lockStatusMessage(capability) : null;
  const lockAvailable = capability === 'biometrics' || capability === 'passcode';

  async function submit() {
    const parsed = parseServerUrl(value);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveUrl(parsed.url);
    } catch {
      setError(SAVE_FAILED_MESSAGE);
      setSaving(false);
    }
  }

  async function toggleLock(enabled: boolean) {
    if (!lockAvailable) return;
    setError(null);
    try {
      await onLockEnabledChange(enabled);
    } catch {
      setError(SAVE_FAILED_MESSAGE);
    }
  }

  return (
    <Screen colors={colors}>
      <View style={styles.header}>
        <Title colors={colors}>App settings</Title>
        <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={onClose} hitSlop={12} testID="close-settings">
          <Text style={[styles.done, { color: colors.green }]}>Done</Text>
        </Pressable>
      </View>
      <Body colors={colors}>
        This is the phone app. Household settings, including your name and the theme, stay inside BYB under your initials.
      </Body>
      <Text style={[styles.label, { color: colors.text }]}>Server address</Text>
      <Field colors={colors} value={value} onChangeText={setValue} onSubmit={() => void submit()} testID="settings-url-input" />
      {error ? <AlertText colors={colors}>{error}</AlertText> : null}
      <PrimaryButton
        label={saving ? 'Saving…' : 'Save address'}
        onPress={() => void submit()}
        colors={colors}
        testID="settings-save-server"
        disabled={saving}
      />
      <View style={[styles.row, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <View style={styles.rowText}>
          <Text style={[styles.label, { color: colors.text }]}>Require Face ID or passcode</Text>
          <Text style={[styles.hint, { color: colors.muted }]}>Asked at launch, and again after the app has been in the background for 30 seconds.</Text>
        </View>
        <Switch
          testID="lock-switch"
          accessibilityLabel="Require Face ID or passcode"
          value={lockEnabled && lockAvailable}
          disabled={!lockAvailable}
          onValueChange={(enabled) => void toggleLock(enabled)}
          trackColor={{ false: colors.border, true: colors.green }}
          thumbColor={colors.card}
        />
      </View>
      {status ? <Body colors={colors}>{status}</Body> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  done: { fontSize: 17, fontWeight: '600' },
  label: { fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  row: { alignItems: 'center', borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 12, padding: 14 },
  rowText: { flex: 1 },
});
