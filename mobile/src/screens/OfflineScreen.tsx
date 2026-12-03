import { serverHost } from '../serverUrl';
import { type Palette } from '../theme';
import { Body, PrimaryButton, Screen, SecondaryButton, Title } from '../ui';

export function OfflineScreen({
  colors,
  serverUrl,
  reason,
  onRetry,
  onChangeServer,
}: {
  colors: Palette;
  serverUrl: string;
  reason: 'unreachable' | 'insecure-redirect';
  onRetry: () => void;
  onChangeServer: () => void;
}) {
  const host = serverHost(serverUrl);
  const detail =
    reason === 'insecure-redirect'
      ? `${host} redirected to an http:// address. BYB Budget will not open that. Serve the server over HTTPS.`
      : `BYB Budget could not open ${host}. The server is only on your private network. Turn Tailscale on, then try again. The address has to be HTTPS, and the phone has to trust the certificate. Tailscale Serve does both.`;

  return (
    <Screen colors={colors}>
      <Title colors={colors}>Can’t reach BYB</Title>
      <Body colors={colors}>{detail}</Body>
      <PrimaryButton label="Try again" onPress={onRetry} colors={colors} testID="retry" />
      <SecondaryButton label="Change server" onPress={onChangeServer} colors={colors} testID="change-server" />
    </Screen>
  );
}
