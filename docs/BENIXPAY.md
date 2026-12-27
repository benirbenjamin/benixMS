# BenixPay Integration

## Status

The official BenixPay documentation at **https://benix.space/docs/pay** is a client-rendered page
whose static HTML contains no usable endpoint/schema information, and its API paths return 404 to
direct inspection. Per the project rule *"do not invent endpoints, parameters, or authentication
methods"*, the adapter in `apps/server/src/services/benixpay.service.ts` is **configuration-driven
and refuses to make calls until real values are supplied**.

No BenixPay endpoint, request field or auth header is hard-coded.

## What is implemented

- `initiatePayment(input)` — POSTs to `${BENIXPAY_BASE_URL}${BENIXPAY_INITIATE_PATH}` with
  `Authorization: Bearer ${BENIXPAY_API_KEY}` (and optional `X-API-Secret`), sending
  `{ reference, amount, currency, description, callback_url, customer_email }`.
- `verifyPayment(reference)` — GETs `${BENIXPAY_BASE_URL}${BENIXPAY_VERIFY_PATH}?reference=...`,
  maps a successful status to `paid: true`, and never trusts the client.
- `verifyWebhookSignature(rawBody, signature)` — HMAC-SHA256 hex comparison against
  `BENIXPAY_WEBHOOK_SECRET` (accepts a `sha256=` prefix).
- Full lifecycle around the adapter:
  - `SubscriptionPayment` rows with `providerReference`, status `PENDING | PAID | FAILED`,
    idempotent activation (`completeSubscriptionPayment` does not double-extend on repeat calls).
  - Webhook handler `POST /api/webhooks/benixpay` (signature verified when the secret is set).
  - `GET /api/businesses/:id/subscription/payments/:reference` verifies pending payments with
    BenixPay and activates the subscription only after server-side verification.
  - Activation extends the subscription from `max(now, currentPeriodEnd)` by `months`.

## What you must provide (from the official docs)

Set in the server environment:

```env
BENIXPAY_BASE_URL=
BENIXPAY_API_KEY=
BENIXPAY_API_SECRET=
BENIXPAY_INITIATE_PATH=
BENIXPAY_VERIFY_PATH=
BENIXPAY_WEBHOOK_SECRET=
BENIXPAY_CURRENCY=RWF
```

Then confirm against the official documentation and adjust, if needed:

1. The exact request body field names for initiation (currently mapped in `initiatePayment`).
2. The response fields for the checkout URL (`checkout_url` / `payment_url` / `url`) and reference
   (`reference` / `payment_reference`) — see the parsing in `initiatePayment`.
3. The verification response status values (`PAID`, `SUCCESS`, `SUCCESSFUL`, `COMPLETED`) — see
   `verifyPayment`.
4. The auth scheme (header names) and whether the webhook signature header is
   `x-benixpay-signature` / `x-signature`.
5. The webhook payload shape (`reference` / `payment_reference` / `data.reference` and status).

These adjustment points are all inside `apps/server/src/services/benixpay.service.ts` and the
webhook route in `apps/server/src/app.ts`.

Until configured, `POST /api/businesses/:id/subscription/payments` returns
`503 BENIXPAY_NOT_CONFIGURED`, and the web UI shows the message. Subscription renewal otherwise
continues to work through the admin dashboard and database.
