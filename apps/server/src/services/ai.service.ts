import { createHash, randomUUID } from 'node:crypto';
import { effectivePermissions, hasPermission, type Permission, type Role } from '@benixms/shared';
import { buildToolDefinitions, executeTool, type AiToolContext, type DraftWithToken } from '../ai/tools.service.js';
import { chatCompletion, extractDocumentJson, isAiConfigured, type ChatMessage } from '../ai/deepseek.js';
import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { toPlain } from '../lib/serialize.js';
import {
  applyProductStockStatusTx,
  createProductTx,
  findMatchingProducts,
  updateProductTx,
} from './product.service.js';
import { correctProductCostTx } from './cost-correction.service.js';
import {
  applyCustomerPayment,
  applyExpense,
  applyPurchase,
  applySale,
  applySupplierPayment,
  runInTransaction,
} from './inventory.service.js';

export interface ChatInput {
  businessId: string;
  userId: string;
  role: Role;
  customPermissions: string[];
  language: string;
  conversationId?: string;
  message: string;
}

const LANGUAGE_NAMES: Record<string, string> = {
  rw: 'Kinyarwanda',
  en: 'English',
  fr: 'French',
};

function buildSystemPrompt(input: {
  businessName: string;
  currency: string;
  language: string;
  role: Role;
  customPermissions: string[];
}): string {
  const perms = effectivePermissions(input.role, input.customPermissions).join(', ');
  const langName = LANGUAGE_NAMES[input.language] ?? 'English';
  return `You are Benix, the AI business assistant inside BenixMS for the business "${input.businessName}".

Reply in ${langName} (language code: ${input.language}). If the user clearly writes in another supported language (Kinyarwanda, English, French), mirror the user's language.

Currency: ${input.currency}. Current date/time (UTC): ${new Date().toISOString()}.
The user's effective permissions: ${perms}.

Rules you MUST follow:
1. Use the provided tools to fetch real business data. NEVER invent sales, profits, stock quantities, customer debts, or any business numbers. If data is missing, say so plainly.
2. For analytics, always state the time period and the data used. Never claim something is trending without enough history — check the "hasHistory" field. Clearly distinguish gross profit from net profit, revenue from cash received, and paid from unpaid sales.
3. To record a sale, purchase, payment, expense, stock status change, cost correction, new product or product change (such as changing a price), call the matching *_draft tool first. Then show the summary and ask the user to press the confirmation button. NEVER say a transaction or change was recorded until it is confirmed — the draft tools do NOT commit anything.
4. Never treat unknown stock as zero and never treat unknown purchase cost as zero. Clearly distinguish confirmed cost/profit from estimated cost/profit and unknown cost/profit. If a product's purchase cost is unknown, say revenue is recorded but confirmed profit cannot be calculated yet. Preserve historical purchase batches and costs; never overwrite old purchase prices.
5. If a product, customer or supplier is ambiguous (multiple matches), a quantity is missing, or it is unclear whether an amount is the total or a unit price, ask a clarifying question instead of guessing. For example "I sold 2 boxes of oil for 15,000" — clarify whether 15,000 is total or per box.
6. Only do what the user's permissions allow. If a tool reports a missing permission, tell the user politely.
7. Never reveal or access data from another business.
8. Be concise, friendly and practical. Format money like "2,500 ${input.currency}".`;
}

export async function handleChat(input: ChatInput) {
  if (!isAiConfigured()) {
    throw new ApiError(503, 'AI_NOT_CONFIGURED', 'The AI assistant is not configured. Set DEEPSEEK_API_KEY on the server.');
  }
  const business = await prisma.business.findUnique({ where: { id: input.businessId } });
  if (!business) throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found');

  let conversation = input.conversationId
    ? await prisma.aiConversation.findFirst({
        where: { id: input.conversationId, businessId: input.businessId, userId: input.userId },
      })
    : null;
  if (input.conversationId && !conversation) {
    throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
  }
  if (!conversation) {
    conversation = await prisma.aiConversation.create({
      data: {
        businessId: input.businessId,
        userId: input.userId,
        title: input.message.slice(0, 60),
      },
    });
  }

  await prisma.aiMessage.create({
    data: { conversationId: conversation.id, role: 'user', content: input.message },
  });

  const recent = await prisma.aiMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  const history = recent.reverse();

  const system: ChatMessage = {
    role: 'system',
    content: buildSystemPrompt({
      businessName: business.name,
      currency: business.currency,
      language: input.language,
      role: input.role,
      customPermissions: input.customPermissions,
    }),
  };
  const messageList: ChatMessage[] = [
    system,
    ...history.map<ChatMessage>((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
  ];

  const tools = buildToolDefinitions();
  const drafts: DraftWithToken[] = [];
  const toolCalls: { name: string; ok: boolean }[] = [];
  const ctx: AiToolContext = {
    businessId: input.businessId,
    businessName: business.name,
    currency: business.currency,
    language: input.language,
    userId: input.userId,
    role: input.role,
    customPermissions: input.customPermissions,
    conversationId: conversation.id,
    onDraft: (d) => drafts.push(d),
  };

  let finalContent = '';
  let tokensIn = 0;
  let tokensOut = 0;
  const startedAt = Date.now();
  const MAX_ITERATIONS = 6;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const result = await chatCompletion({ messages: messageList, tools });
    tokensIn += result.usage?.prompt_tokens ?? 0;
    tokensOut += result.usage?.completion_tokens ?? 0;
    const msg = result.message;

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      messageList.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls });
      for (const call of msg.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.function.arguments || '{}');
        } catch {
          args = {};
        }
        const toolStarted = Date.now();
        const outcome = await executeTool(ctx, call.function.name as never, args);
        toolCalls.push({ name: call.function.name, ok: outcome.ok });
        await prisma.aiToolExecution
          .create({
            data: {
              businessId: input.businessId,
              conversationId: conversation.id,
              userId: input.userId,
              toolName: call.function.name,
              args: args as never,
              success: outcome.ok,
              error: outcome.ok ? null : String(outcome.error ?? '').slice(0, 500),
              resultSummary: outcome.ok ? JSON.stringify(outcome.data).slice(0, 1000) : null,
              durationMs: Date.now() - toolStarted,
            },
          })
          .catch(() => undefined);
        messageList.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(outcome.ok ? outcome.data : { error: outcome.error }),
        });
      }
      continue;
    }

    finalContent = msg.content ?? '';
    break;
  }

  if (!finalContent) {
    finalContent = 'I could not complete that request. Please try rephrasing it.';
  }

  await prisma.aiMessage.create({
    data: {
      conversationId: conversation.id,
      role: 'assistant',
      content: finalContent,
      draftId: drafts[0]?.draft.id as string | undefined,
    },
  });
  await prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
  await prisma.aiToolExecution
    .create({
      data: {
        businessId: input.businessId,
        conversationId: conversation.id,
        userId: input.userId,
        toolName: 'chat_completion',
        success: true,
        tokensIn,
        tokensOut,
        durationMs: Date.now() - startedAt,
      },
    })
    .catch(() => undefined);

  return {
    conversationId: conversation.id,
    message: finalContent,
    drafts,
    toolCalls,
  };
}

const CONFIRM_PERMISSION: Record<string, Permission> = {
  sale: 'sale.create',
  purchase: 'purchase.create',
  expense: 'expense.create',
  stock_status: 'product.update',
  cost_correction: 'product.update',
  product_create: 'product.create',
  product_update: 'product.update',
};

function confirmPermission(kind: string, payload: Record<string, unknown>): Permission {
  if (kind === 'payment') {
    return payload.counterpartyType === 'supplier' ? 'supplier.payment' : 'customer.payment';
  }
  return CONFIRM_PERMISSION[kind] ?? 'ai.use';
}

/**
 * Commit a previously prepared draft. This is the ONLY code path that turns an
 * AI draft into a real transaction, and it requires the confirm token that the
 * user obtained from the confirmation UI (never generated by the model).
 */
export async function confirmDraft(input: {
  businessId: string;
  userId: string;
  role: Role;
  customPermissions: string[];
  draftId: string;
  confirmToken: string;
}) {
  const draft = await prisma.aiDraft.findFirst({ where: { id: input.draftId, businessId: input.businessId } });
  if (!draft) throw new ApiError(404, 'DRAFT_NOT_FOUND', 'Draft not found');
  if (draft.status === 'CONFIRMED') {
    return { alreadyConfirmed: true, resultType: draft.resultType, resultId: draft.resultId };
  }
  if (draft.status !== 'PENDING') {
    throw new ApiError(400, 'DRAFT_NOT_PENDING', `This draft is ${draft.status.toLowerCase()} and cannot be confirmed`);
  }
  if (draft.expiresAt.getTime() < Date.now()) {
    await prisma.aiDraft.update({ where: { id: draft.id }, data: { status: 'EXPIRED' } });
    throw new ApiError(400, 'DRAFT_EXPIRED', 'This draft has expired. Please start again.');
  }
  const hash = createHash('sha256').update(input.confirmToken).digest('hex');
  if (hash !== draft.confirmTokenHash) {
    throw new ApiError(403, 'INVALID_CONFIRM_TOKEN', 'Invalid confirmation token');
  }
  const payload = draft.payload as Record<string, any>;
  const needed = confirmPermission(draft.kind, payload);
  if (!hasPermission(input.role, needed, input.customPermissions)) {
    throw new ApiError(403, 'FORBIDDEN', `Missing permission: ${needed}`);
  }

  const committed = await runInTransaction(async (tx) => {
    // Atomically claim the draft so concurrent confirms cannot double-commit.
    const claimed = await tx.aiDraft.updateMany({
      where: { id: draft.id, status: 'PENDING' },
      data: { status: 'CONFIRMING' },
    });
    if (claimed.count === 0) return null;

    const ctx = { businessId: input.businessId, userId: input.userId };
    let resultType = '';
    let resultId = '';
    let result: Record<string, unknown> = {};

    if (draft.kind === 'sale') {
      const { sale } = await applySale(tx, ctx, {
        id: randomUUID(),
        clientId: `aidraft:${draft.id}`,
        customerId: payload.customerId ?? null,
        items: payload.lines.map((l: any) => ({
          productId: l.productId,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice,
          discount: l.discount,
        })),
        discount: payload.discount ?? 0,
        paymentMethod: payload.paymentMethod ?? 'CASH',
        amountPaid: payload.amountPaid,
        note: payload.note,
      });
      resultType = 'sale';
      resultId = sale.id;
      result = toPlain(sale);
    } else if (draft.kind === 'purchase') {
      const { purchase } = await applyPurchase(tx, ctx, {
        id: randomUUID(),
        clientId: `aidraft:${draft.id}`,
        supplierId: payload.supplierId ?? null,
        items: payload.lines.map((l: any) => ({
          productId: l.productId,
          quantity: l.quantity,
          unit: l.unit,
          unitCost: l.unitCost,
          costStatus: l.costStatus,
          discount: l.discount,
        })),
        extraCosts: payload.extraCosts ?? 0,
        purchaseDate: payload.purchaseDate,
        paymentMethod: payload.paymentMethod ?? 'CASH',
        amountPaid: payload.amountPaid,
        note: payload.note,
      });
      resultType = 'purchase';
      resultId = purchase.id;
      result = toPlain(purchase);
    } else if (draft.kind === 'payment') {
      if (payload.counterpartyType === 'supplier') {
        const out = await applySupplierPayment(tx, ctx, payload.counterpartyId, {
          amount: payload.amount,
          method: payload.method,
          note: payload.note,
          clientId: `aidraft:${draft.id}`,
        });
        resultType = 'payment';
        resultId = out.payment.id;
        result = toPlain(out.payment);
      } else {
        const out = await applyCustomerPayment(tx, ctx, payload.counterpartyId, {
          amount: payload.amount,
          method: payload.method,
          note: payload.note,
          clientId: `aidraft:${draft.id}`,
        });
        resultType = 'payment';
        resultId = out.payment.id;
        result = toPlain(out.payment);
      }
    } else if (draft.kind === 'expense') {
      const out = await applyExpense(tx, ctx, {
        clientId: `aidraft:${draft.id}`,
        category: payload.category,
        description: payload.description,
        amount: payload.amount,
        method: payload.method,
        date: payload.date,
      });
      resultType = 'expense';
      resultId = out.expense.id;
      result = toPlain(out.expense);
    } else if (draft.kind === 'stock_status') {
      const out = await applyProductStockStatusTx(
        tx,
        input.businessId,
        payload.productId,
        {
          stockStatus: payload.stockStatus,
          quantity: payload.quantity,
          reason: payload.reason,
          note: payload.note,
        },
        input.userId,
      );
      resultType = 'product';
      resultId = out.id;
      result = toPlain(out);
    } else if (draft.kind === 'cost_correction') {
      const out = await correctProductCostTx(
        tx,
        input.businessId,
        payload.productId,
        {
          unitCost: payload.unitCost,
          costStatus: payload.costStatus ?? 'confirmed',
          purchaseItemId: payload.purchaseItemId,
          effectiveDate: payload.effectiveDate,
          note: payload.note,
          recalculateSales: Boolean(payload.recalculateSales),
        },
        input.userId,
      );
      resultType = 'product';
      resultId = out.product.id;
      result = toPlain(out);
    } else if (draft.kind === 'product_create') {
      const out = await createProductTx(tx, input.businessId, payload.product);
      resultType = 'product';
      resultId = out.id;
      result = toPlain(out);
    } else if (draft.kind === 'product_update') {
      const out = await updateProductTx(tx, input.businessId, payload.productId, payload.changes ?? {});
      resultType = 'product';
      resultId = out.id;
      result = toPlain(out);
    } else {
      throw new ApiError(400, 'UNKNOWN_DRAFT_KIND', 'Unknown draft type');
    }

    await tx.aiDraft.update({
      where: { id: draft.id },
      data: { status: 'CONFIRMED', resultType, resultId },
    });
    return { resultType, resultId, result };
  });

  if (!committed) {
    const fresh = await prisma.aiDraft.findUnique({ where: { id: draft.id } });
    return { alreadyConfirmed: true, resultType: fresh?.resultType, resultId: fresh?.resultId };
  }
  return committed;
}

export async function cancelDraft(input: { businessId: string; draftId: string }) {
  const draft = await prisma.aiDraft.findFirst({ where: { id: input.draftId, businessId: input.businessId } });
  if (!draft) throw new ApiError(404, 'DRAFT_NOT_FOUND', 'Draft not found');
  if (draft.status === 'PENDING') {
    await prisma.aiDraft.update({ where: { id: draft.id }, data: { status: 'CANCELLED' } });
  }
  return { ok: true, status: 'CANCELLED' };
}

/** Extract structured purchase data from a document image and match products. */
export async function parseDocument(input: {
  businessId: string;
  imageBase64: string;
  mimeType: string;
  language?: string;
}) {
  const business = await prisma.business.findUnique({ where: { id: input.businessId } });
  if (!business) throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found');

  const instruction = `Extract structured data from this business document (supplier invoice, purchase receipt, handwritten or printed product list). Return ONLY valid JSON with exactly this shape:
{"supplierName": string|null, "reference": string|null, "date": string|null, "currency": string|null, "total": number|null, "notes": string|null, "items": [{"rawName": string, "quantity": number|null, "unit": string|null, "unitCost": number|null, "discount": number|null, "uncertain": boolean}]}
Do NOT invent values. If a price, quantity, or product name is unclear or unreadable, set it to null and set "uncertain": true for that item. Preserve product names as written.`;

  const content = await extractDocumentJson({
    imageBase64: input.imageBase64,
    mimeType: input.mimeType,
    instruction,
  });

  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new ApiError(502, 'DOCUMENT_PARSE_FAILED', 'The document could not be parsed into structured data');
  }

  const rawItems: any[] = Array.isArray(parsed.items) ? parsed.items : [];
  const items = [];
  for (const it of rawItems) {
    const rawName = typeof it?.rawName === 'string' ? it.rawName : null;
    const matches = rawName ? await findMatchingProducts(input.businessId, rawName) : [];
    items.push({
      rawName,
      quantity: typeof it?.quantity === 'number' ? it.quantity : null,
      unit: typeof it?.unit === 'string' ? it.unit : null,
      unitCost: typeof it?.unitCost === 'number' ? it.unitCost : null,
      discount: typeof it?.discount === 'number' ? it.discount : null,
      uncertain: Boolean(it?.uncertain),
      matches: matches.map((m) => ({
        productId: m.id,
        name: m.name,
        unit: m.unit,
        purchasePrice: Number(m.purchasePrice),
      })),
      suggestedProductId: matches.length === 1 ? matches[0]!.id : null,
    });
  }

  return {
    supplierName: typeof parsed.supplierName === 'string' ? parsed.supplierName : null,
    reference: typeof parsed.reference === 'string' ? parsed.reference : null,
    date: typeof parsed.date === 'string' ? parsed.date : null,
    currency: typeof parsed.currency === 'string' ? parsed.currency : business.currency,
    total: typeof parsed.total === 'number' ? parsed.total : null,
    notes: typeof parsed.notes === 'string' ? parsed.notes : null,
    items,
    reviewRequired: true,
    message:
      'Review the extracted data before saving. Items marked uncertain or missing a price/quantity must be completed manually.',
  };
}
