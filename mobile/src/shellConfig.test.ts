import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');

function readJson(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')) as Record<string, unknown>;
}

function pngSize(file: string): { width: number; height: number } {
  const data = fs.readFileSync(file);
  expect(data.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

test('the Expo config is the approved identity and does not carry an EAS project', () => {
  const app = readJson('app.json') as { expo: Record<string, unknown> };
  const expo = app.expo;
  const ios = expo.ios as { bundleIdentifier: string; buildNumber: string; config: { usesNonExemptEncryption: boolean } };
  const android = expo.android as { package: string };
  expect(expo.name).toBe('BYB Budget');
  expect(expo.slug).toBe('byb-budget');
  expect(expo.scheme).toBe('byb-budget');
  expect(expo.version).toBe('1.0.0');
  expect(ios.bundleIdentifier).toBe('au.com.bradyoffice.byb');
  expect(android.package).toBe('au.com.bradyoffice.byb');
  expect(ios.buildNumber).toBe('1');
  expect(ios.config.usesNonExemptEncryption).toBe(false);
  expect(expo.owner).toBeUndefined();
  expect(expo.extra).toBeUndefined();
  expect(expo.plugins).toContain('./plugins/withNoCleartext');

  const serialised = JSON.stringify(app);
  expect(serialised).not.toContain('projectId');
  expect(serialised).not.toContain('NSAllowsArbitraryLoads');
  expect(serialised).not.toContain('usesCleartextTraffic');
  expect(serialised).not.toContain('NSPrivacyTracking');
  for (const tracker of ['sentry', 'firebase', 'amplitude', 'mixpanel', 'segment', 'analytics']) {
    expect(serialised.toLowerCase()).not.toContain(tracker);
  }
});

test('eas.json has the three profiles and a placeholder App Store Connect id', () => {
  const eas = readJson('eas.json') as {
    cli: { appVersionSource: string };
    build: Record<string, { developmentClient?: boolean; distribution: string }>;
    submit: { production: { ios: { ascAppId: string } } };
  };
  expect(eas.cli.appVersionSource).toBe('local');
  expect(eas.build.development.developmentClient).toBe(true);
  expect(eas.build.development.distribution).toBe('internal');
  expect(eas.build.preview.distribution).toBe('internal');
  expect(eas.build.production.distribution).toBe('store');
  expect(eas.submit.production.ios.ascAppId).toBe('REPLACE_WITH_APP_STORE_CONNECT_APPLE_ID');
  expect(JSON.stringify(eas)).not.toContain('projectId');
});

test('direct dependencies are the Expo shell and nothing that tracks', () => {
  const pkg = readJson('package.json') as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
  expect(Object.keys(pkg.dependencies).sort()).toEqual([
    'expo',
    'expo-constants',
    'expo-dev-client',
    'expo-linking',
    'expo-local-authentication',
    'expo-secure-store',
    'expo-splash-screen',
    'expo-status-bar',
    'react',
    'react-native',
    'react-native-safe-area-context',
    'react-native-webview',
  ]);
  expect(Object.keys(pkg.devDependencies).sort()).toEqual([
    '@types/jest',
    '@types/node',
    '@types/react',
    'babel-preset-expo',
    'eslint',
    'eslint-config-expo',
    'jest',
    'jest-expo',
    'typescript',
  ]);
  const names = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)].join('\n').toLowerCase();
  for (const tracker of ['sentry', 'firebase', 'amplitude', 'mixpanel', 'segment']) {
    expect(names).not.toContain(tracker);
  }
});

test('placeholder icons are square pngs', () => {
  expect(pngSize(path.join(root, 'assets/images/icon.png'))).toEqual({ width: 1024, height: 1024 });
  expect(pngSize(path.join(root, 'assets/images/splash-icon.png'))).toEqual({ width: 1024, height: 1024 });
  expect(pngSize(path.join(root, 'assets/images/android-icon-foreground.png'))).toEqual({ width: 1024, height: 1024 });
  expect(pngSize(path.join(root, 'assets/images/android-icon-monochrome.png'))).toEqual({ width: 1024, height: 1024 });
  expect(pngSize(path.join(root, 'assets/images/favicon.png'))).toEqual({ width: 48, height: 48 });
});
