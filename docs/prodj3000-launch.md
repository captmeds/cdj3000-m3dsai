# PRODJ3000 launch and monthly membership

The primary app address is https://prodj3000.m3dsai.com. The previous cdj3000.m3dsai.com domain stays compatible with existing sessions. Both use the same Worker, users, library and rooms. Browser storage and login cookies are origin scoped; sign in again and re-add local files when first opening the new address.

The sales page is https://m3dsai.com/prodj3000/. At the v0.1.5 billing launch, new registrations require US$3/month app membership; accounts in the one-time launch snapshot keep free access. This membership does not change the 100 MB library or enable the separate paid-storage plan.

## Deploy order

1. Deploy the CRM signup endpoint accepting the new hostname and versioned membership profile. Legacy clients remain supported.
2. Apply migrate-008.sql to cdj3000-users (additive tables only).
3. Build/deploy the app with both custom domains. Verify public login, protected app redirect, /healthz and account subscription routes.
4. Publish the website. The new page is in the main menu, footer, portfolio and sitemap.

## Payment activation (initial v0.1.4 release was unconfigured)

No Stripe merchant credentials were present on the app Worker. Its billing endpoints return 503 and the account page states checkout is unavailable. No payment, price/product creation or new subscription has been performed by this change. The dashboard now contains an existing PRODJ3000 App Access product (prod_VUSHhLrLHa3JbK) with price price_1UTTN2ILail2UiuzYufTSDfU, US$3/month, in merchant acct_1A6HQbILail2Uiuz. Reuse it rather than creating a duplicate.

Connect the owner's intended Stripe merchant account securely; never paste secrets in a chat. Configure these dedicated Worker secrets through Cloudflare/Wrangler's private inputs:

- PRODJ_STRIPE_SECRET_KEY: live merchant API credential with only the required billing permissions.
- PRODJ_STRIPE_PRICE_ID: an active live per-unit licensed USD 300-cent monthly recurring price, interval_count=1.
- PRODJ_STRIPE_WEBHOOK_SECRET: signing secret for https://prodj3000.m3dsai.com/api/subscription/webhook.

Subscribe the webhook to invoice.paid, invoice.payment_failed, checkout.session.completed, customer.subscription.updated and customer.subscription.deleted. Enable the Stripe customer portal for the intended product and payment/cancellation controls. Validate in an isolated test setup and verify an owner-authorized real-provider checkout before describing payment collection as live. No card purchase is required for the page/domain deployment.

Only a signed live event plus authoritative Stripe invoice/subscription records can update paid status. The success URL never grants membership. Duplicate delivery is recorded idempotently. Current provider state defeats late paid events after cancellation. No credentials/card data appear in the browser. Renewal countdown uses ceil(seconds/86400); canceling at period end shows access remaining without promising renewal.

All signup profiles sync through the existing business-scoped CRM key, independent of marketing opt-in. Payment changes queue a new profile version. CRM receives amount, currency, interval, status and period timestamps; a managed prodj3000-paid tag reflects paid access. Expiry triggers reconciliation. Existing consent, unrelated tags and tenant boundaries are preserved. No email is sent by CRM profile synchronization.

Current billing resources, secure configuration, grandfathering migration and activation details: [App subscriptions](app-subscription.md).
