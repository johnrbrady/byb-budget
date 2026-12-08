# BYB! Budget for iPhone (App Store version)

The same BYB! budget screens, wrapped as an iPhone app with [Capacitor](https://capacitorjs.com). When it first opens, it asks where to keep the budget:

- **Just this phone.** One person, no server, no account, no sign-in. The budget is a file in the app's private storage. Settings → This app has **Save a backup**, **Restore from a backup** and **Move to a BYB! server**.
- **My BYB! server.** The household's own BYB! server, such as the TrueNAS app. People sign in as they do on the web. The app explains how to use Tailscale to reach the server away from home (Settings → This app → Using BYB! away from home).

**Face ID lock** is optional, in Settings → This app, for either mode. It asks again after a minute away.

No server changes were needed. In server mode the app uses the server's existing API. "Move to a BYB! server" replaces the server's budget with the phone's. It needs the server's owner or an admin, and keeps the server's people and passwords.

## How it fits together

| Piece | What it does |
| --- | --- |
| `app/index.html`, `src/app/appMain.jsx` | The app's own page and entry point. `npm run build:app` builds them into `dist-app/` |
| `src/app/AppShell.jsx` | Start screens, phone setup, server address, move to server, lock screen; then the normal budget screens |
| `src/app/connection.js` | Sends the screens' `/api/...` requests to the chosen server, or answers them on the phone |
| `src/app/localApi.js` | The on-phone stand-in for the server: same save counter and conflict rules as `server.js` |
| `src/app/deviceStore.js` | Keeps the phone budget in the app's Library folder, writing a new file before replacing the old one |
| `src/app/backup.js` | Backup files, and moving a phone budget to a server |
| `src/app/lock.js` | Face ID / passcode lock |
| `src/app/TailscaleGuide.jsx` | The plain-language Tailscale explanation |
| `capacitor.config.json`, `ios/` | The Xcode project. Bundle ID `au.com.bradyoffice.byb` |

The web app and the Docker image are unchanged by all this. The app-only code is loaded only from `app/index.html`, and `.dockerignore` keeps `ios/` and `dist-app/` out of the image.

## Building

iPhone apps can only be built on a Mac. A Mac isn't needed here: GitHub Actions has free Mac machines for public repositories.

- **Every push to the `app-store` branch** runs the tests and builds the app for the iPhone Simulator (`.github/workflows/ios-app.yml`). This needs no Apple account.
- **To send a build to TestFlight**, go to GitHub → Actions → *iPhone app* → *Run workflow*, and tick *upload*. This needs the secrets below.

To work on it locally:

```
npm run build:app      # builds dist-app/
npx cap sync ios       # copies it into ios/ (or: npm run app:sync)
```

You can open `app/index.html` with Vite in a browser to try the screens; the phone storage falls back to the browser's localStorage.

## One-time Apple setup (once the developer account is confirmed)

1. **The app record already exists.** The earlier Expo shell (`mobile/` on `main`) went to TestFlight under bundle ID `au.com.bradyoffice.byb`, and this app uses the same ID (John, 9 Dec 2026), so its builds replace the Expo shell in the same TestFlight listing. Only if that record is ever deleted: **App Store Connect → Apps → +**, platform iOS, bundle ID `au.com.bradyoffice.byb`, SKU anything, e.g. `byb-budget`.
2. **Users and Access → Integrations → App Store Connect API → +**, a key with the **Admin** role. Download the `.p8` file; it can only be downloaded once.
3. In the GitHub repository, **Settings → Secrets and variables → Actions**, add:
   - `ASC_KEY_ID`: the key's ID
   - `ASC_ISSUER_ID`: the Issuer ID shown above the keys list
   - `ASC_KEY_P8`: the whole text of the `.p8` file
   - `APPLE_TEAM_ID`: the 10-character Team ID (Membership details)
4. Run the workflow with *upload* ticked. The build appears in App Store Connect → TestFlight after Apple processes it, usually 10–30 minutes. Install the TestFlight app on the iPhone to try it.

## App Store listing checklist

- **Price:** Free.
- **Category:** Finance.
- **Privacy policy URL:** https://github.com/johnrbrady/byb-budget/blob/main/PRIVACY.md (once `PRIVACY.md` is on `main`).
- **App Privacy (nutrition label):** *Data Not Collected*. The app has no analytics or tracking, and the developer receives nothing.
- **Support URL:** https://github.com/johnrbrady/byb-budget/issues
- **Screenshots:** 6.9-inch iPhone (1320 × 2868) at least. The simulator build or TestFlight on a large iPhone can take them.
- **Export compliance:** already answered in the app (`ITSAppUsesNonExemptEncryption` = NO; it uses only the system's standard HTTPS).
- **Age rating:** 4+.

### Notes for App Review (paste into "Notes")

> BYB! is a household budgeting app. It needs no account: on first launch choose **"Just this phone"**, enter any name, and the full app works offline with the budget stored on the device.
>
> The second option, "My BYB! server", connects to a budgeting server the user runs themselves at home (open source, published in the TrueNAS app catalog). These home servers are reached by IP address on the local network or over the user's own Tailscale private network, and normally have no TLS certificate. That is why the app sets NSAllowsArbitraryLoads and NSAllowsLocalNetworking. The app only connects to the address the user types.
>
> Face ID is optional (Settings → This app) and only locks the app.

## Not done yet

- Apple developer account confirmation, then the setup above and the first TestFlight build.
- Screenshots and the listing text.
- Testing on a real iPhone, via TestFlight: Face ID, the share sheet for backups, opening a backup from Files, and reaching a TrueNAS over Tailscale.
