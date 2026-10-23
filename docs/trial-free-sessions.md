# Membership access policy

New accounts register and complete the existing phone/email gates. On their first app visit, one immutable 72-hour trial starts. Both the trial and free plan expose only the original CDJ-3000 player panels and mixer. Trial/free users cannot record, capture Mix Moments, use samplers, external FX units, MIDI tools, multiplayer, PRO DJ LINK relay, preparation or cloud tools. Mixer-integrated EQ/color/beat FX remain part of the mixer.

After 72 hours, each login cookie gets one immutable 1,800-second deadline. Reloads, tabs and reopening the browser with the same cookie do not reset it. The deadline begins on first app access after the trial, rather than counting time on the account/login page. At expiry, the player pauses decks, suspends audio and navigates through logout. The server also rejects expired access and deletes the session. A genuine new sign-in creates a new cookie and another 30-minute session. The trial never restarts.

Existing `app_free_accounts` retain unlimited full access. Paid membership uses the existing verified Stripe USD3/month price and membership ledger. No new Stripe trial, charge, payment method collection or price is added. Full access follows the verified paid-through period; lapse downgrades to the restricted player. Cloud music paid-storage configuration remains unchanged and disabled.

## Enforcement

`APP_TRIAL_ENABLED=1` selects this policy; legacy billing behavior remains available with this flag absent or 0. Apply additive `migrate-010.sql` before enabling the flag. It adds only `app_trials` and `app_free_sessions`; no users, subscriptions or stored music are changed. Existing grandfather rows are read unchanged, never regenerated.

Worker checks every protected request. Trial/free HTML removes module preloads and all optional tool scripts, and loads `free-app.js` instead of the full coordinator. Optional tool assets and APIs are denied server-side. Boot/access responses expose server timestamps and deadlines with no-store caching. A small client monitor anchors countdowns to monotonic time, rechecks server access every15 seconds, and stops the session locally at its known deadline, even while offline. Full trial/paid/legacy and free mode transitions reload through the server. The app's recording entry points also reject an explicitly restricted engine.

These controls govern the app's tools; they cannot prevent independent operating-system audio capture or a modified browser's Web Audio code.

## Validation and rollout

- Node SQLite tests cover exact trial/session boundaries, parallel first visits, immutable reload/tab deadlines, new-login reset, grandfather preservation, verified paid expiry and recording entry-point rejection.
- `tests/e2e_trial_sessions.py` uses a disposable local HTTPS Worker/D1 and generated WAV. It checks server/API/tool-asset denial; native CDJ play and master PCM, mixer access and no recorder/optional modules at all six required sizes in Chromium/WebKit; timer logout, real credential re-login, and paid/legacy full coordinators.
- Existing `tests/e2e_app_subscription.py` checks legacy billing compatibility with the feature flag off. Existing subscription unit tests cover provider-signed billing transitions and USD3/month price validation. No real payment is submitted by this change.
- Deploy only the frozen tested asset build. Preserve current live rollback, vars/secrets/bindings and both domains. No destructive rollback is needed: previous Worker ignores the two new tables. Record actual release/version/HTTP evidence in HANDOFF.md.
