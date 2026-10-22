# DJPRO3000 app subscription

New registrations subscribe for **$3 USD per month**. Existing users at launch keep free app access. This is independent of music-storage billing: do not configure `STRIPE_STORAGE_PRICE_ID` or its webhook secret. The 100 MB library remains available to app subscribers and grandfathered users.

## Current state

Implementation is prepared behind `APP_BILLING_ENABLED=1`; production activation is pending authenticated access to the owner's Stripe account (`medsdeb74@gmail.com`). No live product, payment link, subscription, customer, charge, or database migration has been created by this change. Production Mix Moments remains v0.1.3.

## Registration and access

When enabled, registration explains the recurring price before account creation. After required email/phone steps, `/auth/subscribe` offers a same-origin POST to `/api/app-billing/checkout`. The server creates an account-bound Stripe Checkout subscription session and redirects to its unique HTTPS payment link. A generic reusable public link cannot establish entitlement by itself. Only the subscription page permits form redirects to the exact Stripe Checkout and billing-portal HTTPS hosts; the global app policy is unchanged.

The app, protected assets, APIs and both WebSocket relays require either a grandfathered account or a paid period. Account, email verification, password recovery and subscription management remain reachable. Redirect query parameters never grant access. An expired paid period closes access without deleting the user's account or library.

Signed webhooks at `/api/app-billing/webhook` refetch authoritative Stripe objects, verify live USD 300-cent monthly licensed pricing, customer/user binding, subscription purpose and the latest paid invoice. Bounded raw bodies, five-minute HMAC freshness, duplicate event records and atomic D1 batches protect processing. Failures return 503 for Stripe to retry. Test-mode events never grant production access. No card details enter the app.

## Activation checklist

1. Sign in to the intended Stripe business account. Confirm that live payments and USD recurring subscriptions are available.
2. Create **DJPRO3000 App Access**, with a single active **USD $3.00 / month** licensed recurring price. No trial, coupon, metered price, adjustable quantity or storage upsell. Record its `price_…` ID.
3. Enable a Stripe customer portal that permits payment-method updates and cancellation. Test that cancellation is available to the same customer. The app's Manage subscription POST creates a fresh portal session.
4. Add a webhook endpoint: `https://cdj3000.m3dsai.com/api/app-billing/webhook`, API version `2025-06-30.basil`. Subscribe to `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted`.
5. Enter secrets directly in a trusted terminal; never paste their values in chat, source, logs or PRs:

   ```sh
   npx -y wrangler@4.86.0 secret put STRIPE_SECRET_KEY
   npx -y wrangler@4.86.0 secret put STRIPE_APP_WEBHOOK_SECRET
   npx -y wrangler@4.86.0 secret put STRIPE_APP_PRICE_ID
   ```

6. Validate the exact product, checkout, paid renewal, failed payment, cancellation and portal in a Stripe sandbox against an isolated staging database. Unit provider fixtures are engineering checks, not evidence of a real Stripe payment. The production handler intentionally ignores test events.
7. Immediately before enabling, save current production/rollback versions, export a D1 recovery snapshot and run `migrate-008.sql` once. Its launch marker makes reruns safe: only users present on the first run are grandfathered. Do not run it during ordinary deploy/build/CI. Verify existing owner/user rows have `grandfathered=1` and new fixture rows do not.
8. Set `APP_BILLING_ENABLED=1` in Worker vars and deploy the reviewed release. Preserve existing bindings/secrets and verify production registration, existing-user access, checkout's displayed price and signed paid entitlement. Do not submit a real card/payment without a separately authorized payer.

## Rollback

Removing/disabling `APP_BILLING_ENABLED` opens app access without changing subscription or grandfathering records. It does **not** cancel subscriptions at Stripe. If a billing launch is rolled back, pause new checkout and explicitly manage affected Stripe subscriptions; rolling back Worker code alone must not leave customers paying for unavailable access. Preserve migration tables and the launch marker.

## Local checks

```sh
node --test tests/app-billing.test.mjs
~/.venvs/cdj-pw158/bin/python tests/e2e_app_subscription.py
```

The unit suite uses real isolated SQLite and mocked provider responses. The HTTPS browser suite uses a disposable local Worker/D1 state, Chromium and WebKit at desktop, phone, tablet and landscape sizes. It makes no real Stripe requests or charges.
