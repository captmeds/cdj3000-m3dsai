# PRODJ3000 app subscriptions

New registrations require **USD $3 per month**, billed monthly until canceled. Existing users at the one-time launch snapshot retain free app access. Applicable tax is displayed by Stripe. Paid music storage remains disabled and separate.

## Provider configuration

Merchant `acct_1A6HQbILail2Uiuz` (m3dsai). Product `prod_VUSHhLrLHa3JbK`; live recurring price `price_1UTTN2ILail2UiuzYufTSDfU`. Restricted key scopes: Customers, Customer Portal and Checkout Sessions write; Prices, Invoices and Subscriptions read. Cloudflare secrets contain the credential and webhook secret; no values belong in source or logs.

- `PRODJ_STRIPE_SECRET_KEY`
- `PRODJ_STRIPE_PRICE_ID`
- `PRODJ_STRIPE_WEBHOOK_SECRET`
- `PRODJ_STRIPE_PORTAL_CONFIG_ID`: `bpc_1UTTcjILail2UiuzUkh2q3QO`

Dedicated portal permits invoices, payment updates and cancellation at period end; subscription switching and pause remain off. Other apps' default portal is untouched.

Webhook `we_1UTTa9ILail2UiuzK6tSHo55`: `https://prodj3000.m3dsai.com/api/subscription/webhook`, five events: checkout.session.completed, invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted. Snapshot version 2026-06-24.dahlia uses an already enabled merchant version (Stripe limits the account to three distinct versions). Event bodies identify resources only: authoritative API reads explicitly use 2025-06-30.basil.

## Registration and entitlement

`APP_BILLING_ENABLED=1` enforces paid access. Registration discloses the recurring price. Required email/phone steps precede checkout. `/auth/subscription` creates an account-bound Checkout URL via same-origin POST `/api/subscription/checkout`; `/api/subscription/portal` opens customer management. The old `/auth/subscribe` address redirects. Checkout explicitly disables adaptive currency conversion and enables automatic tax, matching the USD offer.

`app_subscriptions` and `app_subscription_events` (migrate-008.sql) are the canonical membership/CRM records. No parallel app_accounts ledger is used. Apply migrate-009.sql once immediately before activation after a D1 recovery export: it snapshots existing users into app_free_accounts and writes a permanent app_billing_launch marker. Reruns never grandfather later signups. Never run it automatically during builds or ordinary deploys.

The app, protected assets, APIs and WebSocket relays require legacy access or a confirmed paid period. Account, verification, recovery and billing remain reachable. Return query parameters never unlock access. Raw bounded webhook bodies, fresh signatures, duplicate records, current live customer/subscription/price/invoice checks and atomic updates protect entitlement. Provider failures return retryable 503. Test-mode events cannot grant production access. No card details enter the app.

The reusable payment link `plink_1UTTO7ILail2UiuzUHyWBdBS` is deactivated and not used for registration because it cannot establish the same secure account binding. Registration uses its own Checkout payment link.

## Validation and rollback

228 local unit tests and Chromium/WebKit browser checks cover legacy access, expiration, CSRF, price contract, forged returns/signatures, duplicate/late/canceled events and responsive signup. Provider responses are mocked in unit tests; they are not a completed live payment or a sandbox renewal test. Live Checkout creation is verified separately without submitting payment.

Disable APP_BILLING_ENABLED to restore free app access; preserve grandfathering and membership tables. Disabling access enforcement does not cancel Stripe subscriptions. Do not roll back to code that lacks billing management after accepting subscribers. Never delete the one-time marker or rerun launch with a fresh marker.

## Disposable CI fixtures after integration

CI's local Worker setup explicitly applies migration 009 after base schema/migrations 003–008
and before browser-created registrations. This initializes the permanent launch marker in that
local test database; later registrations are not automatically grandfathered. This is a local
fixture step, not a production build/deploy migration.

`e2e_phone.py` explicitly classifies only its generated legacy-phone fixture as grandfathered
before testing the pre-existing account's phone requirement. This preserves its original phone
assertions without giving arbitrary new registrations free access. `e2e_app_subscription.py`
retains its separate temporary HTTPS Worker/database: it seeds an old account, applies migration
009 once, then seeds new and paid accounts and verifies their distinct access outcomes.
