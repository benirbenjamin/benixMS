import { prisma } from '../db.js';
import { queueEmail } from '../email/service.js';
import { ApiError } from '../lib/errors.js';
import { toPlain } from '../lib/serialize.js';
import { sendWhatsAppMessage } from './whatsapp.service.js';

const ticketInclude = {
  messages: { orderBy: { createdAt: 'asc' as const } },
  business: { select: { id: true, name: true } },
};

function ticketNumber() {
  return `TKT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export interface CreateTicketInput {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  businessId?: string | null;
  userId?: string | null;
}

export async function createSupportTicket(input: CreateTicketInput) {
  const email = input.email.trim().toLowerCase();
  let userId = input.userId ?? null;
  let businessId = input.businessId ?? null;
  if (!userId) {
    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { active: true }, orderBy: { createdAt: 'asc' }, take: 1 } },
    });
    if (user) {
      userId = user.id;
      if (!businessId) businessId = user.memberships[0]?.businessId ?? null;
    }
  }
  const ticket = await prisma.supportTicket.create({
    data: {
      number: ticketNumber(),
      businessId,
      userId,
      name: input.name.trim(),
      email,
      phone: input.phone?.trim() || null,
      subject: input.subject.trim(),
      message: input.message.trim(),
      status: 'OPEN',
    },
    include: ticketInclude,
  });
  // Notify the business owner in-app when the ticket belongs to a business.
  if (businessId) {
    await prisma.notification
      .create({
        data: {
          businessId,
          userId: userId ?? undefined,
          type: 'SUPPORT_TICKET',
          title: 'Support ticket submitted',
          message: `Ticket ${ticket.number}: ${ticket.subject}. Our team will reply soon.`,
          data: { ticketId: ticket.id, ticketNumber: ticket.number, actionPath: '/support' } as never,
        },
      })
      .catch(() => undefined);
  }
  return toPlain(ticket);
}

function accessFilter(access: { email?: string | null; businessId?: string | null; userId?: string | null }) {
  const OR: Record<string, unknown>[] = [];
  if (access.userId) OR.push({ userId: access.userId });
  if (access.email) OR.push({ email: access.email.trim().toLowerCase() });
  if (access.businessId) OR.push({ businessId: access.businessId });
  return OR;
}

export async function listTicketsForUser(access: { email?: string | null; businessId?: string | null; userId?: string | null }) {
  const OR = accessFilter(access);
  if (OR.length === 0) return [];
  const tickets = await prisma.supportTicket.findMany({
    where: { OR: OR as never },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
    orderBy: { updatedAt: 'desc' },
    take: 100,
  });
  return toPlain(tickets);
}

export async function getTicketForUser(
  ticketId: string,
  access: { email?: string | null; businessId?: string | null; userId?: string | null },
) {
  const OR = accessFilter(access);
  if (OR.length === 0) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: ticketId, OR: OR as never },
    include: ticketInclude,
  });
  if (!ticket) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  return toPlain(ticket);
}

export async function addUserReply(
  ticketId: string,
  input: {
    body: string;
    name: string;
    email?: string | null;
    businessId?: string | null;
    userId?: string | null;
  },
) {
  const OR = accessFilter(input);
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: ticketId, ...(OR.length ? { OR: OR as never } : {}) },
  });
  if (!ticket) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  if (ticket.status === 'CLOSED') throw new ApiError(400, 'TICKET_CLOSED', 'This ticket is closed');
  await prisma.supportTicketMessage.create({
    data: {
      ticketId,
      senderType: 'USER',
      senderUserId: input.userId ?? null,
      senderName: input.name,
      body: input.body.trim(),
    },
  });
  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { status: 'OPEN', updatedAt: new Date() },
  });
  const updated = await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId }, include: ticketInclude });
  return toPlain(updated);
}

export async function listAllTickets(query: { status?: string } = {}) {
  const tickets = await prisma.supportTicket.findMany({
    where: query.status ? { status: query.status } : undefined,
    include: ticketInclude,
    orderBy: { updatedAt: 'desc' },
    take: 200,
  });
  return toPlain(tickets);
}

export async function countOpenTickets() {
  return prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'ANSWERED'] } } });
}

export async function adminReplyToTicket(
  ticketId: string,
  input: { body: string; senderUserId?: string | null; senderName?: string | null; sendEmail?: boolean; sendWhatsApp?: boolean },
) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  await prisma.supportTicketMessage.create({
    data: {
      ticketId,
      senderType: 'ADMIN',
      senderUserId: input.senderUserId ?? null,
      senderName: input.senderName || 'BenixMS Support',
      body: input.body.trim(),
    },
  });
  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { status: 'ANSWERED', updatedAt: new Date() },
  });

  const subject = `Re: ${ticket.subject} (${ticket.number})`;
  const message = input.body.trim();

  // In-app notification (all active businesses for matching user, or the ticket's business).
  const user = ticket.userId
    ? await prisma.user.findUnique({ where: { id: ticket.userId }, include: { memberships: { where: { active: true } } } })
    : await prisma.user.findUnique({ where: { email: ticket.email }, include: { memberships: { where: { active: true } } } });
  const businessIds = new Set<string>();
  if (ticket.businessId) businessIds.add(ticket.businessId);
  for (const m of user?.memberships ?? []) businessIds.add(m.businessId);
  for (const businessId of businessIds) {
    await prisma.notification
      .create({
        data: {
          businessId,
          userId: user?.id ?? undefined,
          type: 'SUPPORT_REPLY',
          title: 'Support replied to your ticket',
          message: `${ticket.number}: ${message.slice(0, 180)}`,
          data: { ticketId: ticket.id, ticketNumber: ticket.number, actionPath: '/support' } as never,
        },
      })
      .catch(() => undefined);
  }

  if (input.sendEmail !== false) {
    await queueEmail({
      businessId: ticket.businessId ?? businessIds.values().next().value ?? undefined,
      to: ticket.email,
      template: 'subscription',
      language: user?.language ?? 'en',
      vars: { subject, message, businessName: 'BenixMS Support' },
      businessName: 'BenixMS Support',
      relatedType: 'SupportTicket',
      relatedId: ticket.id,
    }).catch(() => undefined);
  }
  if (input.sendWhatsApp !== false && ticket.phone) {
    await sendWhatsAppMessage({
      to: ticket.phone,
      message: `BenixMS Support (${ticket.number}): ${message}`,
      businessId: ticket.businessId,
      relatedType: 'SupportTicket',
      relatedId: ticket.id,
    }).catch(() => undefined);
  }

  const updated = await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId }, include: ticketInclude });
  return toPlain(updated);
}

export async function updateTicketStatus(ticketId: string, status: 'OPEN' | 'ANSWERED' | 'CLOSED') {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  const updated = await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { status },
    include: ticketInclude,
  });
  return toPlain(updated);
}
