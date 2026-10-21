# Private MP3 library and storage subscriptions

Owner-approved plan: every registered account gets **100 MB** (100,000,000 bytes) free. The optional plan is **USD $5/month for 1 GB total** (1,000,000,000 bytes), not 1 GB additional. Individual MP3 files are limited to 100 MB. Normal deck file loading and sampler projects remain on-device; only files explicitly chosen in MY MUSIC upload.

## Deployment prerequisites

- Private R2 bucket `djpro3000-user-music`, binding `MUSIC`. The bucket has been created; public access is not enabled. Do not reuse another business bucket.
- Apply additive `migrate-007.sql` to `cdj3000-users` before deploying the music routes. It creates only music account/track/billing-event tables; no existing users, CRM records or audio are changed.
- The newer master-power/Arrange Gear main is merged and retained.
- Free storage works without Stripe. Paid controls stay disabled until all three Stripe values below are configured. No user is automatically subscribed or charged.

## Stripe setup still required

Use the intended M3DS AI Stripe account to create a product such as **DJPRO3000 Private MP3 Storage — 1 GB** with an active live recurring price of **USD 5.00 every month**, quantity one, no trial. This is storage for users' own files, not access to a music catalogue.

Configure:

- `STRIPE_SECRET_KEY`: a server-side live key with the required customer, price, subscription, invoice, Checkout and billing portal access. Never expose it in JavaScript or chat.
- `STRIPE_STORAGE_PRICE_ID`: the live monthly USD 500-cent price ID. The server verifies amount, currency, interval and live mode before creating Checkout.
- `STRIPE_WEBHOOK_SECRET`: the signing secret for `https://cdj3000.m3dsai.com/api/music-billing/webhook`.

The event destination needs `invoice.paid`, `checkout.session.completed` and `customer.subscription.deleted`. Enable a Stripe billing portal configuration that lets customers manage/cancel their subscription. Checkout and portal are entered only after the signed-in user clicks the relevant button.

Use a protected terminal/secret-entry flow for secrets; do not paste them into chat, source, commits or PR descriptions. This task's available browser was at Stripe sign-in, and no Stripe credentials, price or event destination have been created/configured by Codex. Real paid checkout and renewal are therefore **not verified or operational** yet.

## Entitlement and privacy behavior

Only a fresh verified Stripe signature plus an authoritative paid invoice for the configured live subscription price grants the paid quota through the matching paid invoice line’s period end. A delayed old invoice cannot grant a newer unpaid subscription period. A success URL, client-supplied plan flag or Checkout completion alone grants nothing. Events are idempotent; already-open Checkout is resumed to avoid creating repeated subscriptions.

Every track read, range request, upload and delete checks the authenticated owner. Objects have private owner-scoped random keys, no public URLs, and private/no-store responses. D1 atomically counts ready and pending bytes before accepting an upload, so simultaneous uploads cannot exceed the quota. Stream lengths and MP3 headers are checked without buffering a full song in the Worker. Failed reservations are released; interrupted complete objects can be recovered later.

When a paid period expires, the account returns to the free upload limit. Existing files remain available; no automatic deletion occurs. Over-quota accounts must remove a track or renew before uploading more. Removing a cloud track frees its space and does not erase audio already loaded into a deck.

## Spotify options

Spotify Premium mixing is available through selected DJ partners including rekordbox, Serato and djay. The public developer policy prohibits mixing Spotify audio; a custom streaming connection to this rig needs separate Spotify partner authorization. This branch does not download, convert, upload or route Spotify audio through the mixer.

Sources: [Spotify DJ integrations](https://support.spotify.com/ae-en/article/dj-integration/), [Spotify partner announcement](https://newsroom.spotify.com/2025-09-24/dj-software-integration-premium/), [developer policy](https://developer.spotify.com/policy).

## Validation

`tests/music.test.mjs` checks exact/fresh webhook signatures, payment authority and replay, ownership/origin gating, bounded streams and cancellation, and range parsing. `tests/e2e_music.py` uses an original generated sine MP3 and disposable local fixture accounts against the local Worker/R2 runtime for byte roundtrip, byte ranges, owner isolation, malformed-file cleanup, concurrent quota, plan expiry and native library/deck-loading controls in both browsers at six sizes. Browser checks use an isolated local database/R2 persistence directory and HTTPS Worker with real Secure/HttpOnly disposable session cookies in both engines. Only the generated localhost development certificate is ignored; production authentication and CSP remain unchanged. Physical MIDI and live Stripe payments are separate checks.

The MP3 fixture was generated from a 440 Hz sine wave with ffmpeg/libmp3lame; it contains no third-party music.
