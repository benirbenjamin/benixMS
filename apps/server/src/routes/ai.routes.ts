import { Router } from 'express';
import { aiChatSchema, confirmDraftSchema, parseDocumentSchema, type Role } from '@benixms/shared';
import { prisma } from '../db.js';
import { asyncHandler, ok } from '../lib/http.js';
import { ApiError } from '../lib/errors.js';
import { requirePermission } from '../middleware/auth.js';
import { getSubscriptionState } from '../services/subscription.service.js';
import * as aiService from '../services/ai.service.js';

const router = Router({ mergeParams: true });

router.use(requirePermission('ai.use'));

router.post(
  '/chat',
  asyncHandler(async (req, res) => {
    const input = aiChatSchema.parse(req.body);
    const state = await getSubscriptionState(req.business!.id);
    const aiLimit = state.limits?.aiRequestsPerMonth ?? null;
    if (aiLimit !== null) {
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const used = await prisma.aiToolExecution.count({
        where: { businessId: req.business!.id, toolName: 'chat_completion', createdAt: { gte: monthStart } },
      });
      if (used >= aiLimit) {
        throw new ApiError(402, 'PLAN_LIMIT', `AI request limit reached (${used}/${aiLimit}). Upgrade your plan.`);
      }
    }
    const membership = req.membership!;
    const result = await aiService.handleChat({
      businessId: req.business!.id,
      userId: req.user!.id,
      role: membership.role as Role,
      customPermissions: membership.customPermissions,
      language: input.language ?? req.user!.language,
      conversationId: input.conversationId,
      message: input.message,
    });
    return ok(res, result);
  }),
);

router.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const conversations = await prisma.aiConversation.findMany({
      where: { businessId: req.business!.id, userId: req.user!.id, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
    return ok(res, conversations);
  }),
);

router.get(
  '/conversations/:conversationId/messages',
  asyncHandler(async (req, res) => {
    const conversation = await prisma.aiConversation.findFirst({
      where: { id: req.params.conversationId, businessId: req.business!.id, userId: req.user!.id },
    });
    if (!conversation) throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    const messages = await prisma.aiMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
    });
    return ok(res, messages);
  }),
);

router.post(
  '/drafts/:draftId/confirm',
  asyncHandler(async (req, res) => {
    const input = confirmDraftSchema.parse(req.body);
    const membership = req.membership!;
    const result = await aiService.confirmDraft({
      businessId: req.business!.id,
      userId: req.user!.id,
      role: membership.role as Role,
      customPermissions: membership.customPermissions,
      draftId: req.params.draftId,
      confirmToken: input.confirmToken,
    });
    return ok(res, result);
  }),
);

router.post(
  '/drafts/:draftId/cancel',
  asyncHandler(async (req, res) => {
    return ok(res, await aiService.cancelDraft({ businessId: req.business!.id, draftId: req.params.draftId }));
  }),
);

router.post(
  '/documents/parse',
  asyncHandler(async (req, res) => {
    const input = parseDocumentSchema.parse(req.body);
    const result = await aiService.parseDocument({
      businessId: req.business!.id,
      imageBase64: input.imageBase64,
      mimeType: input.mimeType,
      language: input.language ?? req.user!.language,
    });
    return ok(res, result);
  }),
);

export default router;
