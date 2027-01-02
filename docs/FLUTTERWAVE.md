# Flutterwave payments (multi-currency)

BenixMS uses **Flutterwave Standard Payments (v3)** for subscription payments.
Users can pay in RWF, USD, EUR, GBP, KES, UGX, TZS, NGN, GHS or ZAR. Amounts are converted
using **live exchange rates** and confirmed through Flutterwave's webhook + live verify API.

## Required environment variables

Set these on the **server** (Vercel → Project → Settings → Environment Variables, or
`apps/server/.env` locally):

```env
FLUTTERWAVE_PUBLIC_KEY=FLWPUBK_TEST-your_public_key
FLUTTERWAVE_SECRET_KEY=FLWSECK_TEST-your_secret_key
FLUTTERWAVE_ENCRYPTION_KEY=
FLUTTERWAVE_WEBHOOK_HASH=your-webhook-secret-hash
FLUTTERWAVE_BASE_URL=https://api.flutterwave.com/v3
FLUTTERWAVE_REDIRECT_URL=
FLUTTERWAVE_PAYMENT_OPTIONS=card,mobilemoney,banktransfer,ussd
PLATFORM_BASE_CURRENCY=RWF
EXCHANGE_RATE_API_URL=https://open.er-api.com/v6/latest
EXCHANGE_RATE_CACHE_MINUTES=10
```

Use test keys first (`FLWSECK_TEST-...`), then replace them with live keys
(`FLWSECK-...`) when you switch the Flutterwave account to live mode.

## Where to get the keys

1. Sign in to the [Flutterwave Dashboard](https://dashboard.flutterwave.com) → **Settings → API Keys**.
2. Copy **Public Key** and **Secret Key** into `FLUTTERWAVE_PUBLIC_KEY` and `FLUTTERWAVE_SECRET_KEY`.
3. Copy **Encryption Key** into `FLUTTERWAVE_ENCRYPTION_KEY` (optional for Standard Payments).

## Webhook setup

1. In Flutterwave Dashboard → **Settings → Webhooks**.
2. Set the **Callback URL / Webhook URL** to:
   ```
   https://ms.benix.space/api/webhooks/flutterwave
   ```
3. Set a **Secret Hash** (any strong random string) and copy the exact same value into
   `FLUTTERWAVE_WEBHOOK_HASH`.
4. BenixMS checks the `verif-hash` header and then **verifies the transaction live** via
   `GET /transactions/:id/verify` before activating a subscription. A forged webhook cannot activate a plan.

## Multi-currency & live conversion

- Plan prices are stored in `PLATFORM_BASE_CURRENCY` (default `RWF`).
- The public pricing page, subscription page, and checkout use live rates from
  `EXCHANGE_RATE_API_URL` (default `https://open.er-api.com/v6/latest`, no API key needed).
- Example: `GET /api/exchange-rates?base=RWF` returns `{ base, rates, updatedAt }`.
- When a user pays in USD/EUR/etc., the subscription payment stores:
  - `amount` + `currency` = what the user actually paid (sent to Flutterwave),
  - `baseAmount` + `baseCurrency` + `exchangeRate` = platform reporting amount.
- Custom negotiated per-business prices are converted with the same live rate.

## Payment flow

1. User opens **Subscription**, chooses duration + currency (e.g. USD).
2. `POST /api/businesses/:id/subscription/payments`:
   - computes price (includes negotiated monthly price if set),
   - converts to chosen currency via live FX,
   - creates a `PENDING` `SubscriptionPayment` (`provider = 'FLUTTERWAVE'`),
   - calls Flutterwave `POST /payments` and returns `checkoutUrl`.
3. User pays on Flutterwave checkout and returns to `/subscription?reference=...`.
4. BenixMS polls `GET /subscription/payments/:reference`, which verifies with Flutterwave and
   activates/extents the subscription (`completeSubscriptionPayment` is idempotent).
5. The webhook also confirms the payment and sends the confirmation email/WhatsApp/in-app notification.

## Testing

- Use Flutterwave **test keys** and test card details from Flutterwave's docs.
- Pay for a plan; confirm the payment row shows `PAID` and `provider = FLUTTERWAVE`.
- Check that when paying in USD the payment shows USD amount and the admin revenue uses `baseAmount` (RWF).
- If live rates fail to load, the app shows a clear error and the user can pay in base currency.

## Notes

- The legacy `BENIXPAY_*` variables and webhook remain in code for backwards compatibility,
  but new subscription checkouts use Flutterwave.
- Never put Flutterwave secret keys in the web/mobile/desktop bundles.
