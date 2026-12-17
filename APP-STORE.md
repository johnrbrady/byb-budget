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
- **Privacy policy URL:** https://github.com/johnrbrady/byb-budget/blob/app-store/PRIVACY.md. The app links to the same address (`src/app/links.js`) from the start screen and Settings → This app. If `app-store` is ever merged into `main` and deleted, change both to the `main` address first.
- **App Privacy (nutrition label):** *Data Not Collected*. The app has no analytics or tracking, and the developer receives nothing.
- **Support URL:** https://github.com/johnrbrady/byb-budget/issues (also linked in Settings → This app).
- **Account deletion (5.1.1(v)):** server mode has Settings → Account → Delete my account. A member or admin is removed; the owner's deletion erases that server's household and leaves a new install. Phone mode has no account. Servers older than this change answer "needs updating", so update the TrueNAS app when this ships.
- **Screenshots:** 6.9-inch iPhone (1320 × 2868) at least. The simulator build or TestFlight on a large iPhone can take them.
- **Export compliance:** already answered in the app (`ITSAppUsesNonExemptEncryption` = NO; it uses only the system's standard HTTPS).
- **Age rating:** 4+.

### Notes for App Review (paste into "Notes")

> BYB! is a household budgeting app. It needs no account: on first launch choose **"Just this phone"**, enter any name, and the full app works offline with the budget stored on the device.
>
> The second option, "My BYB! server", connects to a budgeting server the user runs themselves at home (open source, published in the TrueNAS app catalog). These home servers are reached by IP address on the local network or over the user's own Tailscale private network, and normally have no TLS certificate. That is why the app sets NSAllowsArbitraryLoads and NSAllowsLocalNetworking. The app only connects to the address the user types.
>
> Face ID is optional (Settings → This app) and only locks the app.
>
> "Just this phone" is the complete app, not a demo: every budgeting feature works there. The server option only changes where the same budget is stored. A server account can be deleted in the app under Settings → Account → Delete my account. The privacy policy is linked on the first screen and in Settings → This app.

## Pricing plan (not set up yet)

John's plan (17 Dec 2026): free while it's tested, then **$10 a year with the first 3 months free**, to cover the Apple developer fee. The TrueNAS web version stays free. Nothing below is set up; it's what the switch will need.

- **App Store Connect:** accept the Paid Apps Agreement and add banking and tax details (Business → Agreements). Choose whether to join the App Store Small Business Program (15% commission instead of 30%).
- **Product:** an auto-renewable subscription, yearly, with an introductory offer of 3 months free. Apple runs the trial; people are charged only if they don't cancel.
- **In the app:** StoreKit purchase code (for Capacitor, a plugin such as RevenueCat's or a small native StoreKit 2 bridge), a screen that says plainly "Free for 3 months, then $10 a year, renews automatically until cancelled", a **Restore purchases** button, and links to the privacy policy and Terms of Use (Apple's standard EULA is fine) on that screen and in the listing (guideline 3.1.2).
- **Review risk:** guideline 3.1.2(a) says a subscription must give "ongoing value". BYB! runs on the phone or the household's own server, so there's no service of ours behind it. Updates and support count, but say so in the listing and review notes. A one-off $10 unlock (a non-consumable in-app purchase, with an "XX-day Trial" item for the free period under 3.1.1) avoids the question.
- **People who already have it:** when the subscription arrives, the app can read Apple's `AppTransaction` (original purchase date) and leave early testers free if wanted. Nothing needs building now for that.
- **What stays free:** decide whether everything sits behind the subscription after 3 months, or budgeting on the phone stays free and the subscription is for household sync. Locking people out of their own budget data is likely to be rejected; at the least, viewing and backing up must keep working.
- **TrueNAS web version:** a one-time, dismissible note after sign-in pointing to the iPhone app. Web-only (never inside the iPhone app, which would be steering under 3.1.1). Draft wording is in the store listing doc.

## Not done yet

- Apple developer account confirmation, then the setup above and the first TestFlight build.
- Screenshots (6.9-inch, 1320 × 2868) and the listing text (draft in the store listing doc).
- App Store Connect forms: App Privacy (Data Not Collected), the age rating questionnaire, the privacy policy URL, review notes.
- Update the TrueNAS app to the release with account deletion before App Review.
- Testing on a real iPhone, via TestFlight: Face ID, the share sheet for backups, opening a backup from Files, and reaching a TrueNAS over Tailscale.
