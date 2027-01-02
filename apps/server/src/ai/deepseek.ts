import { config } from '../config.js';
import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatResult {
  message: ChatMessage;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

export function isAiConfigured(): boolean {
  return Boolean(config.deepseek.apiKey);
}

/** User-facing error: never expose provider balances, keys or raw upstream errors. */
function aiUnavailableError(): ApiError {
  return new ApiError(
    503,
    'AI_UNAVAILABLE',
    'The AI assistant is temporarily unavailable. Please try again later or contact support.',
  );
}

async function recordProviderIncident(status: number, detail: string) {
  logger.error({ status, detail: detail.slice(0, 500) }, 'DeepSeek provider error');
  try {
    await prisma.auditLog.create({
      data: {
        action: status === 402 || /insufficient|balance|quota/i.test(detail) ? 'ai.insufficient_balance' : 'ai.provider_error',
        entityType: 'AiProvider',
        metadata: { status, detail: detail.slice(0, 800) } as never,
      },
    });
  } catch {
    // Audit logging must never break the user request.
  }
}

/** Admin-only: inspect the DeepSeek account balance. */
export async function getDeepSeekBalance(): Promise<{
  configured: boolean;
  ok: boolean;
  isAvailable?: boolean;
  balances?: { currency: string; totalBalance: string; grantedBalance: string; toppedUpBalance: string }[];
  error?: string;
}> {
  if (!isAiConfigured()) return { configured: false, ok: false, error: 'DEEPSEEK_API_KEY is not set' };
  try {
    const res = await fetch(`${config.deepseek.baseUrl.replace(/\/$/, '')}/user/balance`, {
      headers: { Authorization: `Bearer ${config.deepseek.apiKey}`, Accept: 'application/json' },
    });
    const json = (await res.json().catch(() => null)) as {
      is_available?: boolean;
      balance_infos?: { currency?: string; total_balance?: string; granted_balance?: string; topped_up_balance?: string }[];
      error?: { message?: string };
    } | null;
    if (!res.ok) {
      return { configured: true, ok: false, error: json?.error?.message ?? `DeepSeek balance request failed (${res.status})` };
    }
    return {
      configured: true,
      ok: true,
      isAvailable: json?.is_available !== false,
      balances: (json?.balance_infos ?? []).map((b) => ({
        currency: String(b.currency ?? 'USD'),
        totalBalance: String(b.total_balance ?? '0'),
        grantedBalance: String(b.granted_balance ?? '0'),
        toppedUpBalance: String(b.topped_up_balance ?? '0'),
      })),
    };
  } catch (err) {
    return { configured: true, ok: false, error: err instanceof Error ? err.message : 'Could not reach DeepSeek' };
  }
}

/**
 * Call DeepSeek's OpenAI-compatible chat completions endpoint.
 * Docs: base URL https://api.deepseek.com, model "deepseek-flash".
 */
export async function chatCompletion(input: {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  temperature?: number;
}): Promise<ChatResult> {
  if (!isAiConfigured()) {
    logger.error('DEEPSEEK_API_KEY is missing');
    throw aiUnavailableError();
  }
  const url = `${config.deepseek.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const body: Record<string, unknown> = {
    model: config.deepseek.model,
    messages: input.messages,
    temperature: input.temperature ?? 0.2,
    stream: false,
  };
  if (input.tools && input.tools.length > 0) {
    body.tools = input.tools;
    body.tool_choice = 'auto';
  }

  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.deepseek.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        lastError = `DeepSeek API error ${res.status}: ${text.slice(0, 300)}`;
        const balanceProblem =
          res.status === 402 || /insufficient\s*(balance|quota)|balance.*(low|zero)|quota.*exceeded/i.test(text);
        if (balanceProblem) {
          await recordProviderIncident(402, text || 'Insufficient balance');
          throw aiUnavailableError();
        }
        if (res.status >= 500 && attempt === 0) continue;
        await recordProviderIncident(res.status, text);
        throw aiUnavailableError();
      }
      const json = (await res.json()) as {
        choices?: { message?: ChatMessage }[];
        usage?: ChatResult['usage'];
      };
      const message = json.choices?.[0]?.message;
      if (!message) {
        await recordProviderIncident(502, 'Empty response from DeepSeek');
        throw aiUnavailableError();
      }
      return { message, usage: json.usage };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      lastError = err instanceof Error ? err.message : 'Unknown AI error';
      logger.warn({ err }, 'DeepSeek request failed');
    }
  }
  await recordProviderIncident(502, lastError || 'Failed to reach the AI provider');
  throw aiUnavailableError();
}

/**
 * Extract structured data from an invoice/document image using an
 * OpenAI-compatible multimodal provider. DeepSeek chat is text/tool-focused;
 * if your DeepSeek account supports image input you can point VISION_* at it,
 * otherwise configure another multimodal provider. Keys stay server-side.
 */
export async function extractDocumentJson(input: {
  imageBase64: string;
  mimeType: string;
  instruction: string;
}): Promise<string> {
  const v = config.vision;
  if (!v.apiKey || !v.baseUrl || !v.model) {
    throw new ApiError(
      503,
      'VISION_NOT_CONFIGURED',
      'Document recognition is not configured. Set VISION_API_KEY, VISION_BASE_URL and VISION_MODEL on the server.',
    );
  }
  const url = `${v.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${v.apiKey}` },
    body: JSON.stringify({
      model: v.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: input.instruction },
            {
              type: 'image_url',
              image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}` },
            },
          ],
        },
      ],
    }),
  });
  const json = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
  } | null;
  if (!res.ok) {
    throw new ApiError(502, 'VISION_PROVIDER_ERROR', 'Failed to analyze the document', json);
  }
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new ApiError(502, 'VISION_PROVIDER_ERROR', 'No content returned by vision provider');
  return content;
}
