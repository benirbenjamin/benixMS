# WhatsApp notifications (Meta Cloud API)

BenixMS sends WhatsApp messages through the official **WhatsApp Cloud API** (Meta).
No third-party gateway is required.

## What BenixMS sends automatically

| Event | Recipient | Trigger |
| --- | --- | --- |
| Invoice email + WhatsApp copy | Customer (customer phone) | **Sales → Email invoice** (email) or the WhatsApp icon on a sale |
| Payment confirmation | Business owner phone (`Business.phone`) | Admin confirms a manual payment, or Flutterwave settles a payment |
| Admin follow-up message | Business owner phone | **Admin → Payments → Send message** |
| WhatsApp test | Any number | **Admin → WhatsApp messages → Send test** |

Every send is stored in `WhatsAppLog` (Admin → WhatsApp messages) with status
`SENT`, `DELIVERED`, `READ` or `FAILED` and the provider message id.

> **24-hour rule (important):** WhatsApp allows free-form text messages only inside the
> 24-hour customer-service window (after the customer messages you). Outside that window
> Meta requires an **approved template**. If you set `WHATSAPP_TEMPLATE_NAME`, BenixMS
> sends that template with the full message text as `{{1}}`.

---

## 1. Create the Meta app

1. Go to <https://developers.facebook.com/apps> and sign in with the Facebook account that
   owns the business.
2. Click **Create App** → choose **Business** → give it a name (e.g. `BenixMS Notifications`).
3. In the app dashboard, click **Add product** → find **WhatsApp** → **Set up**.

## 2. Add the WhatsApp phone number

1. In **WhatsApp → API Setup**, connect a phone number.
   - You can use the free Meta test number first (it can message up to 5 verified recipients).
   - For production, add your real business number (it must not be active on the regular
     WhatsApp app). Verify it with the SMS/voice code.
2. Copy these values from **API Setup**:
   - **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
   - **WhatsApp Business Account ID** → `WHATSAPP_BUSINESS_ACCOUNT_ID` (optional but useful)
   - **Temporary access token** (for testing) or create a permanent token (step 3).

## 3. Create a permanent access token (production)

Temporary tokens expire after 24 hours. For production:

1. Open **Business Settings → Users → System Users** and create a system user (Admin).
2. Click **Assign Assets** → assign your WhatsApp Business Account with **Full control**.
3. Click **Generate New Token** → choose the app → select `whatsapp_business_messaging`
   and `whatsapp_business_management` → generate.
4. Copy the token into `WHATSAPP_ACCESS_TOKEN`.

## 4. Configure the webhook (delivery status updates)

1. In the app dashboard open **WhatsApp → Configuration**.
2. Click **Edit** on the Webhook section.
   - **Callback URL:** `https://ms.benix.space/api/webhooks/whatsapp`
   - **Verify token:** the same random string you put in `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
     (for example `benix-verify-2026`).
3. Click **Verify and save**. BenixMS answers the `hub.challenge` handshake automatically.
4. Click **Manage** next to Webhook fields and subscribe to **messages**.
5. Copy the **App Secret** from **App Settings → Basic** into `WHATSAPP_APP_SECRET`.
   BenixMS verifies the `X-Hub-Signature-256` header on every webhook POST when it is set.

## 5. Optional: approved template (outside 24h window)

1. In **WhatsApp → Template Manager** (or Business Settings → WhatsApp Account → Message Templates),
   create a template category **Utility**, e.g.:
   - Name: `payment_confirmation`
   - Body: `{{1}}`
   - Language: English (US)
2. Wait for **Approved** status.
3. Set in your server environment:
   ```env
   WHATSAPP_TEMPLATE_NAME=payment_confirmation
   WHATSAPP_TEMPLATE_LANGUAGE=en_US
   ```
   BenixMS will then send every message as that template with the full message text as
   parameter `{{1}}`. Alternatively leave `WHATSAPP_TEMPLATE_NAME` empty to send free-form
   text inside the 24-hour window.

## 6. Server environment variables

Add these to your server environment (Vercel → Project → Settings → Environment Variables,
or `apps/server/.env` locally):

```env
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_PHONE_NUMBER_ID=123456789012345
WHATSAPP_BUSINESS_ACCOUNT_ID=098765432109876
WHATSAPP_API_VERSION=v20.0
WHATSAPP_WEBHOOK_VERIFY_TOKEN=benix-verify-2026
WHATSAPP_APP_SECRET=your_meta_app_secret
WHATSAPP_TEMPLATE_NAME=
WHATSAPP_TEMPLATE_LANGUAGE=en_US
WHATSAPP_DEFAULT_COUNTRY_CODE=250
```

`WHATSAPP_DEFAULT_COUNTRY_CODE=250` turns local numbers like `0788123456` into
`250788123456`, which is what the Cloud API expects. Numbers already starting with `+`
or the country code are passed through.

Restart / redeploy the server after changing environment variables.

## 7. Test it

1. In the web app open **Admin → WhatsApp messages**.
2. Enter your own phone number (e.g. `0788123456`) and click **Send test**.
3. Check the log row: `SENT` means Meta accepted it; hover/read the error if `FAILED`.
   For the free test number, remember to add the recipient in **API Setup → To** first.
4. Then confirm a manual payment in **Admin → Businesses → Manual payment → Confirm**
   and verify the business receives the email + WhatsApp message.

## Troubleshooting

| Error | Fix |
| --- | --- |
| `(#100) Invalid parameter` / recipient not in allowed list | With the Meta test number, add the recipient under API Setup → To. |
| `(#131030) Recipient phone number not in allowed list` | Same as above for test numbers; production numbers have no such list. |
| `(#190) Access token expired` | Temporary token expired — create a permanent System User token. |
| `Message template ... does not exist` | Check `WHATSAPP_TEMPLATE_NAME` / language matches the approved template exactly. |
| `WhatsApp is not configured` | `WHATSAPP_ACCESS_TOKEN` or `WHATSAPP_PHONE_NUMBER_ID` is missing. |
| Webhook verification fails | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` must match exactly what you typed in Meta. |
