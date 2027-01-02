# Environment Variables

All secrets live on the **server only**. Never put them in the web, desktop or mobile bundles.

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | no | `development` / `production` |
| `PORT` | no | API port (default `4000`) |
| `APP_URL` | yes (prod) | Public web URL, used for CORS and email links |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | yes | Access token signing secret |
| `JWT_REFRESH_SECRET` | yes | Refresh token secret |
| `ACCESS_TOKEN_TTL` | no | Access token lifetime (default `15m`) |
| `REFRESH_TOKEN_TTL_DAYS` | no | Refresh token lifetime (default `30`) |
| `ENTITLEMENT_SIGNING_SECRET` | yes | Signs subscription entitlements (HS256) |
| `DEEPSEEK_API_KEY` | for AI | DeepSeek API key |
| `DEEPSEEK_BASE_URL` | no | Default `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | no | Default `deepseek-flash` |
| `VISION_API_KEY` | for OCR | Multimodal provider key for document recognition |
| `VISION_BASE_URL` | for OCR | OpenAI-compatible base URL |
| `VISION_MODEL` | for OCR | Multimodal model name |
| `SMTP_HOST` | for email | `smtp.resend.com` |
| `SMTP_PORT` | for email | `587` |
| `SMTP_SECURE` | for email | `false` (STARTTLS on 587) |
| `SMTP_USERNAME` | for email | `resend` |
| `SMTP_PASSWORD` | for email | Resend API key |
| `SMTP_FROM_EMAIL` | for email | Verified sender address |
| `SMTP_FROM_NAME` | no | Sender display name |
| `BENIXPAY_BASE_URL` | no | Default `https://benix.space` |
| `BENIXPAY_API_KEY` | for payments | BenixPay merchant secret key (`bp_sec_...` / `bp_test_sec_...`) |
| `BENIXPAY_API_SECRET` | no | Optional extra `X-API-Secret` header |
| `BENIXPAY_INITIATE_PATH` | no | Default `/api/v1/benixpay/checkout` |
| `BENIXPAY_VERIFY_PATH` | no | Optional status endpoint (payments settle via webhook by default) |
| `BENIXPAY_WEBHOOK_SECRET` | for payments | Webhook signing secret; webhook URL `https://ms.benix.space/api/webhooks/benixpay` |
| `BENIXPAY_CURRENCY` | no | Default `RWF` |
| `FLUTTERWAVE_PUBLIC_KEY` | for payments | Flutterwave public key (`FLWPUBK_TEST-...` / `FLWPUBK-...`) |
| `FLUTTERWAVE_SECRET_KEY` | for payments | Flutterwave secret key (`FLWSECK_TEST-...` / `FLWSECK-...`) |
| `FLUTTERWAVE_ENCRYPTION_KEY` | no | Flutterwave encryption key (optional) |
| `FLUTTERWAVE_WEBHOOK_HASH` | for payments | Secret hash configured in Flutterwave Dashboard → Webhooks; webhook URL `https://ms.benix.space/api/webhooks/flutterwave` |
| `FLUTTERWAVE_BASE_URL` | no | Default `https://api.flutterwave.com/v3` |
| `FLUTTERWAVE_REDIRECT_URL` | no | Optional payment return URL (defaults to `/subscription?reference=...`) |
| `FLUTTERWAVE_PAYMENT_OPTIONS` | no | Default `card,mobilemoney,banktransfer,ussd` |
| `PLATFORM_BASE_CURRENCY` | no | Currency plan prices are stored in (default `RWF`) |
| `EXCHANGE_RATE_API_URL` | no | Live FX API base (default `https://open.er-api.com/v6/latest`) |
| `EXCHANGE_RATE_CACHE_MINUTES` | no | Cache live rates for N minutes (default 10) |
| `WHATSAPP_ACCESS_TOKEN` | for WhatsApp | Meta System User access token for WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | for WhatsApp | Sender phone number ID from Meta WhatsApp Business |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | no | WhatsApp Business Account (WABA) ID |
| `WHATSAPP_API_VERSION` | no | Graph API version (default `v20.0`) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | for webhook | Any random string you also enter in Meta webhook setup |
| `WHATSAPP_APP_SECRET` | for webhook | Meta App Secret; verifies `X-Hub-Signature-256` |
| `WHATSAPP_TEMPLATE_NAME` | no | Approved template name for business-initiated messages (`{{1}}` = message) |
| `WHATSAPP_TEMPLATE_LANGUAGE` | no | Template language code (default `en_US`) |
| `WHATSAPP_DEFAULT_COUNTRY_CODE` | no | Prefix for local numbers (default `250`) |
| `SUBSCRIPTION_GRACE_DAYS` | no | Default `14` |
| `SYNC_MAX_INTERVAL_DAYS` | no | Default `2` |
| `ADMIN_EMAIL` | seed | Platform admin email |
| `ADMIN_PASSWORD` | seed | Platform admin password |
| `ADMIN_EMAILS` | no | Comma-separated extra emails promoted to platform admin |

## Client variables

| Variable | Location | Description |
| --- | --- | --- |
| `VITE_API_URL` | `apps/web/.env` (build-time) | Backend base URL for web + desktop |
| `API_URL` | `apps/mobile/src/api.ts` | Backend base URL for Android |

## Notes

- **AI model**: DeepSeek's API is OpenAI-compatible (`base_url=https://api.deepseek.com`,
  model `deepseek-flash`). DeepSeek chat is tool/text-oriented. Document recognition uses the
  separately configurable `VISION_*` provider; if your DeepSeek account supports image input you can
  point `VISION_*` at it. If no vision provider is configured, document upload returns `503
  VISION_NOT_CONFIGURED` and manual entry remains available.
- **Resend**: verify your sender domain with the required SPF and DKIM records before sending.
- **BenixPay**: legacy adapter in `docs/BENIXPAY.md`; subscriptions now use **Flutterwave** (`docs/FLUTTERWAVE.md`).
- **Flutterwave**: see `docs/FLUTTERWAVE.md` for keys, webhook and multi-currency setup.
- **WhatsApp**: see `docs/WHATSAPP.md` for the Meta app setup and template guide.
