# Splitwise style expense sharing app website-https://splitwise-1fe83.web.app/

The app uses Firebase Authentication and Firestore. Groups, expenses, activity, and user profiles are stored in Firestore and group data is kept current with snapshot listeners. No application data is read from or written to browser `localStorage`.


## Fresh clone configuration

The live Firebase configuration and local project selection are intentionally not checked into this public repository. Copy `js/firebase-init.example.js` to `js/firebase-init.js`, then replace the placeholders with the web app configuration from **your own** Firebase project. Copy `.firebaserc.example` to `.firebaserc` and set your project ID. These local files are ignored by Git. Verify Firebase Authentication, Firestore rules, App Check and allowed API restrictions before deploying. The original local configuration remains unchanged.

## Firebase setup

1. In Firebase Console, enable Google under **Authentication → Sign-in method**.
2. Create/enable the Firestore database for your Firebase project.
3. Open **Firestore Database → Rules**, paste the contents of `firestore.rules`, and publish them. They cover group membership, email invites, and joining by an invite token.
4. Add the URL where you host this app to **Authentication → Settings → Authorized domains**.
5. Serve `index.html` from a local web server or host; browser module imports will not work from a `file://` URL.

The Firebase web config is in `js/firebase-init.js`. Confirm it points to your Firebase project before deploying. Existing demo records are intentionally not imported; create groups and expenses after signing in.

## Build and deploy

```sh
npm install
npm run build
firebase login
firebase deploy
```

Configure Hosting for your own Firebase project. The deploy publishes Hosting, Firestore rules, and the query indexes configured in `firebase.json`. Review the Firebase project and sign-in account before deploying. Add the final Hosting domain to **Authentication → Settings → Authorized domains**.

The app creates a random invite token for each group and copies a `?join=...` link. Invitees sign in first; the token rule then lets them add their own UID to the matching group. For the two-account check, sign into the first Google account in a normal window and the second in a private window, join with the link, then compare expenses and balances. Removed members lose access to that group's live data because group reads are checked against current membership.

The mobile bottom menu has Groups, Friends, Activity, and Account. Group pages show expenses, balances, totals, and activity. Expenses and settlements are group-only; the previous friend-to-friend/no-group flow is no longer shown or loaded. Modals fill the screen on small displays. Expense amounts use INR (₹); exact and percentage splits must reconcile to the entered total, and equal splits distribute leftover paise.

## Use it on a phone

The quickest route is to publish to Firebase Hosting over HTTPS and install it as a PWA. On Android, open the hosted URL in Chrome and choose **Install app** (or **Add to Home screen**). On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**. Sign in and test group invitations in both installed and browser versions. The current service worker caches the app shell; expense data and Google sign-in still need a network connection. Activity notifications are currently an in-app Activity feed with an unread badge; system push notifications need Firebase Cloud Messaging setup.

To make an Android APK that keeps using the deployed site (so Hosting updates appear without reinstalling the APK), follow [ANDROID_APP.md](ANDROID_APP.md). It uses Bubblewrap to create a Trusted Web Activity. Android builds need Android Studio and the Android SDK. Capacitor's remote `server.url` setting is intended for live-reload development, not production. iOS builds/signing need Xcode on macOS (or a hosted Mac build service).

## Firestore data

- `users/{uid}` stores `name`, `email`, `emailLower`, and `photo`.
- `groups/{gid}` stores `name`, `type`, `memberIds`, `createdBy`, and optional `pendingEmails`.
- `expenses/{id}` stores group, payer, amount, splits, member IDs, date, category, and comments.
- `activity/{id}` stores activity text, group, member IDs, and timestamp.
