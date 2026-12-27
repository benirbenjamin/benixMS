import { config } from '../config.js';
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
    throw new ApiError(503, 'AI_NOT_CONFIGURED', 'The AI assistant is not configured. Set DEEPSEEK_API_KEY on the server.');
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
        if (res.status >= 500 && attempt === 0) continue;
        throw new ApiError(502, 'AI_PROVIDER_ERROR', lastError);
      }
      const json = (await res.json()) as {
        choices?: { message?: ChatMessage }[];
        usage?: ChatResult['usage'];
      };
      const message = json.choices?.[0]?.message;
      if (!message) throw new ApiError(502, 'AI_PROVIDER_ERROR', 'Empty response from DeepSeek');
      return { message, usage: json.usage };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      lastError = err instanceof Error ? err.message : 'Unknown AI error';
      logger.warn({ err }, 'DeepSeek request failed');
    }
  }
  throw new ApiError(502, 'AI_PROVIDER_ERROR', lastError || 'Failed to reach the AI provider');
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
