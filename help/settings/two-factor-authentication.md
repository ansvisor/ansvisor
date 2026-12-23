---
title: Turn on two-factor authentication (2FA)
route: /dashboard/settings/account
keywords: [two-factor, 2fa, authenticator app, recovery codes, totp, security code, mfa]
synonyms: [secure my account, google authenticator, lost my phone, new phone, sign-in code, verification code, turn off 2fa]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json, web/src/components/settings/two-factor-card.tsx, web/src/components/auth/two-factor-form.tsx]
---
Two-factor authentication keeps your account safe even if someone learns your password. After your password, signing in asks for a 6-digit code from an authenticator app on your phone. It's in **Settings › Profile › Two-factor authentication (2FA)**, on every plan.

## Turn it on

Click **Turn on** and scan the QR code with an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password. Can't scan it? Type the key shown under it into the app. Enter the 6-digit code the app shows and click **Verify**.

## Save your recovery codes

Next you get ten recovery codes. **Copy** or **Download** them and keep them somewhere safe: they're shown only once. **Regenerate** makes a new set and the old codes stop working.

## Signing in

After your password, enter the current code from your app. Without your phone, choose **Use a recovery code**. Each code works once, and using one turns two-factor off, so set it up again on your new phone.

## Turn it off

Click **Turn off** and enter a code from your app to confirm. Your recovery codes are deleted too.
