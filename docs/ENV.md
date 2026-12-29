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
| `BENIXPAY_BASE_URL` | for payments | BenixPay API base URL (from official docs) |
| `BENIXPAY_API_KEY` | for payments | BenixPay API key |
| `BENIXPAY_API_SECRET` | no | BenixPay API secret (if required) |
| `BENIXPAY_INITIATE_PATH` | for payments | Initiate-payment path (from official docs) |
| `BENIXPAY_VERIFY_PATH` | for payments | Verify-payment path (from official docs) |
| `BENIXPAY_WEBHOOK_SECRET` | no | HMAC secret to verify webhooks |
| `BENIXPAY_CURRENCY` | no | Default `RWF` |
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
- **BenixPay**: see `docs/BENIXPAY.md`.
