import { useState } from 'react';

import { parseServerUrl } from '../serverUrl';
import { SAVE_FAILED_MESSAGE } from '../storage';
import { type Palette } from '../theme';
import { AlertText, Body, Field, PrimaryButton, Screen, Title } from '../ui';

export function SetupScreen({
  colors,
  notice,
  onSave,
}: {
  colors: Palette;
  notice: string | null;
  onSave: (url: string) => Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(notice);
  const [saving, setSaving] = useState(false);

  async function submit() {
    const parsed = parseServerUrl(value);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(parsed.url);
    } catch {
      setError(SAVE_FAILED_MESSAGE);
      setSaving(false);
    }
  }

  return (
    <Screen colors={colors}>
      <Title colors={colors}>Connect to BYB</Title>
      <Body colors={colors}>
        Enter the HTTPS address of your BYB server. For now the server is only on your private network, so Tailscale needs to be on.
      </Body>
      <Field colors={colors} value={value} onChangeText={setValue} onSubmit={() => void submit()} testID="server-url-input" />
      {error ? <AlertText colors={colors}>{error}</AlertText> : null}
      <PrimaryButton
        label={saving ? 'Saving…' : 'Save and open'}
        onPress={() => void submit()}
        colors={colors}
        testID="save-server"
        disabled={saving}
      />
    </Screen>
  );
}
