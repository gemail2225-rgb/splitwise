# Build the Android app

This project is a Progressive Web App. To make an Android APK that always opens
the deployed site, package it as a Trusted Web Activity (TWA). The app loads
`https://splitwise-1fe83.web.app` from Chrome, so each Hosting deployment is
available in the app on its next launch or refresh. The phone needs an internet
connection. You do not rebuild the APK for normal website changes.

Capacitor's `server.url` setting is for live-reload development servers and is
documented as not intended for production. TWA is the production packaging path
for this hosted PWA.

## One-time setup on Windows

1. Install Android Studio. In Android Studio's SDK Manager, install the Android
   SDK Platform and Build Tools. The first Bubblewrap run can also offer to
   install the Android build dependencies.
2. Confirm the PWA is deployed at `https://splitwise-1fe83.web.app` and that this
   domain is listed in Firebase Authentication's Authorized domains.
3. Open PowerShell and install Bubblewrap. The `.cmd` form avoids the Windows
   PowerShell script execution policy issue:

   ```powershell
   npm.cmd install --global @bubblewrap/cli
   ```

4. Create the native project in a separate folder so Android build files and
   signing keys do not get published with Firebase Hosting:

   ```powershell
   New-Item -ItemType Directory -Force "$env:USERPROFILE\Downloads\splitwise-android"
   Set-Location "$env:USERPROFILE\Downloads\splitwise-android"
   bubblewrap.cmd init --manifest https://splitwise-1fe83.web.app/manifest.json
   ```

   Follow the prompts. Choose a permanent Android package ID (for example,
   `com.yourname.splitwiseapp`) and keep the generated signing key and its
   passwords backed up somewhere private. The same signing key is required for
   future APK updates distributed outside Google Play.

5. Build the signed APK:

   ```powershell
   bubblewrap.cmd build
   ```

   Bubblewrap creates `app-release-signed.apk`; install it on a connected phone
   with USB debugging enabled using:

   ```powershell
   bubblewrap.cmd install
   ```

## Verify the app opens full-screen

The APK can open before domain verification, but Chrome will show browser
controls until Digital Asset Links are configured. Bubblewrap creates an
`assetlinks.json` file using the app's package ID and signing certificate.
After building:

1. Copy that generated file into this website project at
   `.well-known/assetlinks.json`.
2. From the website project folder, deploy it with:

   ```powershell
   firebase.cmd deploy --only hosting
   ```

3. Open `https://splitwise-1fe83.web.app/.well-known/assetlinks.json` on your
   phone/browser and confirm it returns the JSON file. Restart the app.

If you publish through Google Play with Play App Signing, use the **App signing
key certificate** fingerprint from Play Console in `assetlinks.json`, not the
upload key fingerprint. Keep the signing key safe; losing it can prevent you
from shipping a compatible update.

## Updating the app

Deploy normal web changes from the website project with:

```powershell
npm.cmd run build
firebase.cmd deploy --only hosting
```

The installed TWA continues to use the same URL and loads the updated site the
next time it opens or refreshes. Changes to the Android package itself, its app
icon, or signing identity require a new APK. A Play Store release of an APK
update also needs the Android version code incremented.
