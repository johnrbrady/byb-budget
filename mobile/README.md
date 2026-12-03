# BYB Budget (iPhone)

A native shell around the existing BYB web app. The Express server in the
repository root is unchanged. This app stores the server address, opens that
site in a WebView, and locks the screen with Face ID or the device passcode.

The icon and splash in `assets/images/` are placeholders (a green disc with
three bands). Replace them with the real bowl-and-bands mark before an App
Store release. Regenerate the placeholders with `npm run assets:placeholders`.

## Requirements

- Node.js 22 or 23
- A Mac with Xcode, for anything that runs on the simulator or a device
- An [Expo](https://expo.dev) account and the EAS CLI (`npm install -g eas-cli`)
- An Apple Developer Program membership, for TestFlight
- The BYB server on **HTTPS**, with a certificate the iPhone trusts

The server in this repo speaks HTTP and expects TLS in front of it (see the
Helmet note in `server.js`). Tailscale Serve is the straightforward way to
put HTTPS on the private network. The phone will not load an `http://`
address.

`plugins/withNoCleartext.js` keeps App Transport Security closed:
`NSAllowsArbitraryLoads` is false and there is no exception domain list.
`eas build` for `production` and `preview` also sets
`NSAllowsLocalNetworking` to false. A development build leaves that Expo
dev-client exception in place so Metro can be loaded over http on the LAN.
The release Android manifest does not allow cleartext. The debug manifest
does, which is the React Native default for Metro and is not in a store build.

Tailscale has to be connected on the phone. The app has no path to BYB except
the address you type in.

## Run it

```bash
cd mobile
npm install
npx expo start
```

`expo-dev-client` is installed, so Expo Go will not open this project. On a
Mac, `npx expo run:ios` builds a development client and installs it on the
simulator. For a phone:

```bash
eas build -p ios --profile development
```

That profile is an internal development client (`eas.json`), not a TestFlight
build.

## First launch

The app asks for the server address, for example
`https://byb.your-tailnet.ts.net`. `https://` is required. A host with no
scheme is saved as HTTPS. `http://` is refused. The address is stored in the
iOS keychain (SecureStore, this device only, not in an iCloud backup).

**App settings** (the bar above the budget) changes the address and the lock.
The budget's own settings stay inside the web app, under your initials.

The lock is on unless you turn it off. It runs at launch, and again when the
app returns from the background after 30 seconds. A short switch away does
not ask again. If the phone has no Face ID and no passcode, the lock is
skipped and App settings says so. With a passcode but no Face ID, the
passcode is used.

The WebView keeps cookies and `localStorage`, which is where BYB stores the
sign-in token, so you stay signed in across launches. Pull down to refresh
(the iOS control is the WebView's own; Android uses a refresh control around
it). The iOS edge swipe, and the Android back button, go back inside the site.
Links to other sites, `mailto:`, and `tel:` open in the system apps. The CSV
import on Reports uses the document picker. The spreadsheet export builds a
blob URL in the page; WebKit on iOS often does not save that into Files.

There is no analytics and no tracking SDK.

## TestFlight

Do this once, on your machine. Nothing here contains an EAS project id or an
Expo `owner`. `eas init` writes those, and that change belongs in a later PR.

1. In App Store Connect, create an app with bundle id `au.com.bradyoffice.byb`.
   Copy the app's Apple ID (a number, not the bundle id).
2. In `eas.json`, replace `REPLACE_WITH_APP_STORE_CONNECT_APPLE_ID` with that number.
3. From `mobile/`:

```bash
eas login
eas init
eas build -p ios --profile production
eas submit -p ios --profile production
```

`eas build -p ios --profile production` produces the store build.
`eas submit` sends it to TestFlight. Add yourself as a tester in App Store
Connect.

`production.autoIncrement` is false, so `ios.buildNumber` stays `"1"` until
you change it. App Store Connect rejects a second upload with the same build
number. Bump `ios.buildNumber` in `app.json` before every later upload.

`usesNonExemptEncryption` is false. The app only uses standard HTTPS. If App
Store Connect asks about export compliance, answer that the app uses
encryption that is exempt (HTTPS only).

The `preview` profile is an internal install (ad hoc), not TestFlight.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npx expo-doctor
npx expo export --platform ios --output-dir /tmp/byb-ios-export
```

GitHub Actions runs the typecheck, lint, and Jest job on changes under
`mobile/`. It does not build a native binary.
