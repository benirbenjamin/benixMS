import { translate, type Language } from '@benixms/i18n';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layout(businessName: string, title: string, body: string): string {
  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
      <div style="background:#0f172a;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <div style="font-size:18px;font-weight:700;">${esc(businessName)}</div>
        <div style="font-size:13px;opacity:.8;margin-top:2px;">BenixMS</div>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;border:1px solid #e2e8f0;border-top:0;">
        <h1 style="font-size:20px;margin:0 0 16px;">${esc(title)}</h1>
        ${body}
      </div>
      <p style="text-align:center;color:#94a3b8;font-size:12px;margin-top:16px;">
        ${esc(businessName)} &middot; Powered by BenixMS
      </p>
    </div>
  </body>
</html>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface TemplateArgs {
  language: Language;
  vars: Record<string, string | number | undefined>;
  businessName?: string;
}

function t(lang: Language, key: string, vars?: Record<string, string | number>): string {
  return translate(lang, key, vars);
}

function p(text: string): string {
  return `<p style="font-size:14px;line-height:1.6;margin:0 0 12px;">${text}</p>`;
}

function summaryRow(label: string, value: string): string {
  return `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;">${esc(label)}</td><td style="padding:6px 0;text-align:right;font-weight:600;font-size:13px;">${esc(value)}</td></tr>`;
}

export function renderTemplate(template: string, args: TemplateArgs): RenderedEmail {
  const lang = args.language ?? 'en';
  const v = args.vars;
  const business = String(v.businessName ?? args.businessName ?? 'BenixMS');

  switch (template) {
    case 'verify_email': {
      const subject = t(lang, 'emails.verify_subject');
      const link = String(v.link ?? '');
      const body =
        p(`Hello ${esc(v.name ?? '')},`) +
        p('Please verify your email address by clicking the button below.') +
        `<p style="margin:16px 0;"><a href="${esc(link)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block;">Verify email</a></p>` +
        p(`Or open this link: <br><span style="color:#2563eb;word-break:break-all;">${esc(link)}</span>`);
      return { subject, html: layout(business, subject, body), text: `${subject}: ${link}` };
    }
    case 'reset_password': {
      const subject = t(lang, 'emails.reset_subject');
      const link = String(v.link ?? '');
      const body =
        p(`Hello ${esc(v.name ?? '')},`) +
        p('Click the button below to reset your password. This link expires in 1 hour.') +
        `<p style="margin:16px 0;"><a href="${esc(link)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block;">Reset password</a></p>` +
        p(`Or open this link: <br><span style="color:#2563eb;word-break:break-all;">${esc(link)}</span>`);
      return { subject, html: layout(business, subject, body), text: `${subject}: ${link}` };
    }
    case 'welcome': {
      const subject = t(lang, 'emails.welcome_subject');
      const body = p(`Welcome ${esc(v.name ?? '')}!`) + p('Your BenixMS account is ready. Create your business to get started.');
      return { subject, html: layout('BenixMS', subject, body), text: subject };
    }
    case 'invoice': {
      const number = String(v.invoiceNumber ?? '');
      const subject = t(lang, 'emails.invoice_subject', { number, business });
      const rows = [
        ['Invoice', `#${number}`],
        ['Customer', String(v.customerName ?? '')],
        ['Total', String(v.total ?? '')],
        ['Amount paid', String(v.amountPaid ?? '')],
        ['Balance due', String(v.balanceDue ?? '')],
        ['Due date', String(v.dueDate ?? '—')],
      ]
        .map(([l, val]) => summaryRow(l, val))
        .join('');
      const body =
        p(`Hello ${esc(v.customerName ?? '')},`) +
        p(`Please find your invoice from ${esc(business)}. The PDF invoice is attached to this email.`) +
        `<table style="width:100%;border-collapse:collapse;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin:12px 0;">${rows}</table>` +
        p('Thank you for your business.');
      return { subject, html: layout(business, `Invoice #${number}`, body), text: `${subject} — total ${v.total ?? ''}` };
    }
    case 'debt_reminder': {
      const subject = t(lang, 'emails.debt_reminder_subject', { business });
      const body =
        p(`Hello ${esc(v.customerName ?? '')},`) +
        p(`This is a friendly reminder that you have an outstanding balance of <strong>${esc(v.balance ?? '')}</strong> with ${esc(business)}.`) +
        (v.dueDate ? p(`Payment due date: ${esc(v.dueDate)}`) : '') +
        p('Please contact us to arrange payment. Thank you.');
      return { subject, html: layout(business, subject, body), text: `${subject} — balance ${v.balance ?? ''}` };
    }
    case 'report': {
      const period = String(v.period ?? '');
      const subject = t(lang, 'emails.report_subject', { period, business });
      const rows = [
        ['Sales (revenue)', String(v.revenue ?? '')],
        ['Cost of goods sold', String(v.cogs ?? '')],
        ['Gross profit', String(v.grossProfit ?? '')],
        ['Operating expenses', String(v.expenses ?? '')],
        ['Net profit', String(v.netProfit ?? '')],
        ['Money received', String(v.cashReceived ?? '')],
      ]
        .map(([l, val]) => summaryRow(l, val))
        .join('');
      const body =
        p(`Here is your ${esc(period)} report for ${esc(business)}.`) +
        `<table style="width:100%;border-collapse:collapse;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin:12px 0;">${rows}</table>`;
      return { subject, html: layout(business, subject, body), text: `${subject}` };
    }
    case 'subscription': {
      const subject = String(v.subject ?? 'Subscription update');
      const messageHtml = esc(String(v.message ?? '')).replace(/\n/g, '<br>');
      const body = p(messageHtml);
      return {
        subject,
        html: layout(business, subject, body),
        text: `${subject} — ${String(v.message ?? '')}`,
      };
    }
    default: {
      const subject = String(v.subject ?? 'Notification');
      return { subject, html: layout(business, subject, p(esc(String(v.message ?? '')))), text: subject };
    }
  }
}
