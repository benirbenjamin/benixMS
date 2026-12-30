import { prisma } from '../db.js';
import { queueEmail } from '../email/service.js';
import { ApiError } from '../lib/errors.js';
import { sendWhatsAppMessage } from './whatsapp.service.js';

export interface PaymentMessageOptions {
  message?: string;
  sendEmail?: boolean;
  sendWhatsApp?: boolean;
  createNotification?: boolean;
}

export function buildPaymentMessage(input: {
  businessName: string;
  amount: number;
  currency: string;
  planName: string;
  months: number;
  periodEnd?: Date | null;
}) {
  const amount = Number(input.amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const end = input.periodEnd
    ? ` Your subscription is active until ${input.periodEnd.toISOString().slice(0, 10)}.`
    : '';
  return (
    `Hello ${input.businessName}, we received your payment of ${amount} ${input.currency} ` +
    `for the ${input.planName} plan (${input.months} month(s)).${end} Thank you for using BenixMS.`
  );
}

/**
 * Send the real payment-confirmation message to the paying business by email,
 * WhatsApp (when configured) and in-app notification. Best effort per channel.
 */
export async function sendSubscriptionPaymentMessage(
  paymentId: string,
  opts: PaymentMessageOptions = {},
) {
  const payment = await prisma.subscriptionPayment.findUnique({
    where: { id: paymentId },
    include: {
      plan: true,
      business: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          currency: true,
          members: {
            where: { active: true },
            include: { user: { select: { email: true, name: true, language: true } } },
            orderBy: { createdAt: 'asc' },
            take: 1,
          },
        },
      },
      subscription: { select: { currentPeriodEnd: true } },
    },
  });
  if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');

  const business = payment.business;
  const owner = business.members[0]?.user;
  const email = business.email || owner?.email || null;
  const message =
    opts.message?.trim() ||
    buildPaymentMessage({
      businessName: business.name,
      amount: Number(payment.amount),
      currency: payment.currency || business.currency || 'RWF',
      planName: payment.plan.name,
      months: payment.months,
      periodEnd: payment.subscription?.currentPeriodEnd ?? null,
    });

  const result: {
    email: { queued: boolean; to: string | null; error?: string };
    whatsapp: { sent: boolean; status: string; skipped?: string; error?: string };
  } = {
    email: { queued: false, to: email },
    whatsapp: { sent: false, status: 'SKIPPED', skipped: 'Not requested' },
  };

  if (opts.createNotification !== false) {
    await prisma.notification
      .create({
        data: {
          businessId: business.id,
          type: 'SUBSCRIPTION_PAID',
          title: 'Payment confirmed',
          message,
          data: { paymentId: payment.id, actionPath: '/subscription' } as never,
        },
      })
      .catch(() => undefined);
  }

  if (opts.sendEmail !== false && email) {
    try {
      await queueEmail({
        businessId: business.id,
        to: email,
        template: 'subscription',
        language: owner?.language ?? 'en',
        vars: { subject: 'Payment confirmed', message, businessName: business.name },
        businessName: business.name,
        relatedType: 'SubscriptionPayment',
        relatedId: payment.id,
      });
      result.email.queued = true;
    } catch (err) {
      result.email.error = err instanceof Error ? err.message : 'Email queue failed';
    }
  }

  if (opts.sendWhatsApp !== false) {
    const res = await sendWhatsAppMessage({
      to: business.phone,
      message,
      businessId: business.id,
      relatedType: 'SubscriptionPayment',
      relatedId: payment.id,
    });
    result.whatsapp = { sent: res.sent, status: res.status, skipped: res.skipped, error: res.error };
  }

  return {
    paymentId: payment.id,
    message,
    recipientEmail: email,
    phone: business.phone,
    email: result.email,
    whatsapp: result.whatsapp,
  };
}
