# Invite links, referrals and QR sharing

One module, `packages/invite`, is used by the server and the three apps.

| Code | Who | Opens |
| --- | --- | --- |
| `LMW-P-1A2B3C` | a partner (Partner ID) | Partner App |
| `LMW-O-4DD61BCA` | an outlet (start of its id) | Partner App |
| `M-SAM3122` | a merchant (merchant code) | Merchant App |

The Outlet Admin App has no sign-up, so no invite leads to it.

`https://superadmin.lotmorewins.com/invite/<code>`:

- **App installed:** the app opens by itself (App Links / Universal Links) and keeps the code.
- **Android, not installed:** Google Play with `referrer=referral_code%3D<code>`. On first launch the app reads it through
  the Play Install Referrer API (`expo-application`).
- **iPhone, not installed:** the App Store link from Settings → App downloads when its type is *Store*. Until then the
  web version of the app (`partner.` / `merchant.lotmorewins.com`), which reads the code. After an App Store install the person
  opens the link again or types the code: iOS passes nothing through an install.
- **Computer:** a page with the code and the store links.

The app keeps the code (SecureStore) until someone registers or signs in, for 90 days at most. The server checks it again
when the account is created and stores the referrer then. Nothing changes it afterwards.

## Set up once

1. **Database:** migration `29_merchant_referred_by` must be applied before the server code is deployed.
2. **Google Play signing certificates:** apps installed from Play are signed by Google. For each app copy the SHA-256 from
   Play Console → App integrity → App signing into the server's environment:
   `ANDROID_APP_LINK_SHA256_PARTNER`, `ANDROID_APP_LINK_SHA256_MERCHANT` (comma separated for several). The upload keys are
   already listed in `apps/web/lib/app-association.ts`.
3. **iOS:** turn on *Associated Domains* for both bundle IDs in the Apple Developer account, then make new iOS builds.
   `APPLE_TEAM_ID` overrides the team in `app-association.ts`.
4. **Check:** `https://superadmin.lotmorewins.com/.well-known/assetlinks.json` and
   `/.well-known/apple-app-site-association` must answer 200 without a redirect.

## Tests

Start a server on the TEST database, then `BASE_URL=http://localhost:3105 npx tsx prisma/test-invites.ts`.

The install referrer only exists for installs made by Google Play. Test it with an internal testing track: open an invite
link on a phone without the app, install from the page it opens, and start the app.
