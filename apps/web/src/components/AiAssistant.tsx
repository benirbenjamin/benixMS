import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bot, Check, ImagePlus, Mic, Plus, Send, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Spinner } from './ui';

interface DraftItem {
  draft: Record<string, any>;
  confirmToken: string;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  drafts?: DraftItem[];
  draftState?: Record<string, { status: string; message?: string }>;
}

const SUGGESTIONS: Record<string, string[]> = {
  en: [
    'How much profit did I make today?',
    'Which products should I restock?',
    'Who owes me money?',
    'What were my best selling products this month?',
    'Change the selling price of Rice to 5,500',
    'Which products have unknown purchase costs?',
    'I sold 2 Rice ABC for 5,000',
  ],
  rw: [
    'Nakoreye inyungu ingana iki uyu munsi?',
    'Ni ibihe bicuruzwa nkwiye kugura?',
    'Ni bande bangwa amafaranga?',
    'Ni ibihe bicuruzwa byagurishijwe cyane uku kwezi?',
    'Nagurishije Umuceri 2 kuri 5,000',
  ],
  fr: [
    "Combien ai-je gagné aujourd'hui ?",
    'Quels produits dois-je réapprovisionner ?',
    "Qui me doit de l'argent ?",
    'Quelles sont mes meilleures ventes ce mois-ci ?',
    "J'ai vendu 2 sacs de riz pour 5 000",
  ],
};

let idCounter = 0;
const nextId = () => `m${Date.now()}_${idCounter++}`;

function DraftCard({
  item,
  state,
  onConfirm,
  onCancel,
}: {
  item: DraftItem;
  state?: { status: string; message?: string };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const d = item.draft;
  const kindLabel: Record<string, string> = {
    sale: 'Sale',
    purchase: 'Purchase',
    payment: 'Payment',
    expense: 'Expense',
    stock_status: 'Stock status change',
    cost_correction: 'Cost correction',
    product_create: 'New product',
    product_update: 'Product change',
  };
  const done = state?.status === 'confirmed' || state?.status === 'cancelled';
  return (
    <div className="mt-2 rounded-lg border border-brand-200 bg-brand-50/50 p-3 text-sm dark:border-brand-800 dark:bg-brand-900/20">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {kindLabel[d.kind] ?? d.kind} — confirmation required
        </span>
        <Badge tone={state?.status === 'confirmed' ? 'green' : state?.status === 'cancelled' ? 'red' : 'yellow'}>
          {state?.status ?? 'pending'}
        </Badge>
      </div>

      {Array.isArray(d.lines) && (
        <ul className="mb-2 space-y-1">
          {d.lines.map((l: any, i: number) => (
            <li key={i} className="flex justify-between gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                {l.productName} — {l.quantity} {l.unit}
                {l.needsReview ? ' ⚠' : ''}
              </span>
              <span className="font-medium">
                {typeof l.lineTotal === 'number' ? l.lineTotal.toLocaleString() : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
        {d.customerName && <p>Customer: {d.customerName}</p>}
        {d.supplierName && <p>Supplier: {d.supplierName}</p>}
        {d.counterpartyName && <p>Counterparty: {d.counterpartyName}</p>}
        {typeof d.total === 'number' && <p>Total: <strong>{d.total.toLocaleString()}</strong></p>}
        {typeof d.estimatedGrossProfit === 'number' && (
          <p>Estimated gross profit: {d.estimatedGrossProfit.toLocaleString()}</p>
        )}
        {d.profitCompleteness && d.profitCompleteness !== 'complete' && (
          <p className="text-amber-600">
            Profit is {d.profitCompleteness === 'estimated' ? 'estimated, not confirmed' : 'incomplete — purchase cost unknown'}
          </p>
        )}
        {Array.isArray(d.warnings) && d.warnings.length > 0 && (
          <ul className="mt-1 list-disc pl-4 text-amber-600">
            {d.warnings.map((w: string, i: number) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        {typeof d.amount === 'number' && <p>Amount: <strong>{d.amount.toLocaleString()}</strong></p>}
        {d.description && <p>Description: {d.description}</p>}
        {d.paymentMethod && <p>Payment: {d.paymentMethod}</p>}
        {d.kind === 'stock_status' && (
          <>
            <p>Product: <strong>{d.productName}</strong></p>
            <p>New stock status: <strong>{d.stockStatus}</strong>{typeof d.quantity === 'number' ? ` — ${d.quantity}` : ''}</p>
          </>
        )}
        {d.kind === 'cost_correction' && (
          <>
            <p>Product: <strong>{d.productName}</strong></p>
            <p>Unit cost: <strong>{Number(d.unitCost).toLocaleString()}</strong> ({d.costStatus})</p>
            {d.recalculateSales && <p>Affected unknown-cost sales will be recalculated.</p>}
          </>
        )}
        {d.kind === 'product_create' && d.product && (
          <>
            <p>New product: <strong>{d.product.name}</strong></p>
            <p>Selling price: {Number(d.product.sellingPrice ?? 0).toLocaleString()} / {d.product.unit ?? 'pcs'}</p>
            <p>Purchase cost: {d.product.purchasePrice != null ? `${Number(d.product.purchasePrice).toLocaleString()} (${d.product.costStatus ?? 'confirmed'})` : 'Unknown'}</p>
          </>
        )}
        {d.kind === 'product_update' && (
          <>
            <p>Product: <strong>{d.productName}</strong></p>
            {d.changes &&
              Object.entries(d.changes as Record<string, unknown>).map(([key, value]) => (
                <p key={key}>
                  {key}: <strong>{Array.isArray(value) ? value.join(', ') : String(value)}</strong>
                </p>
              ))}
          </>
        )}
      </div>

      {state?.message && (
        <p className={`mt-2 text-xs ${state.status === 'confirmed' ? 'text-emerald-600' : 'text-red-600'}`}>
          {state.message}
        </p>
      )}

      {!done && !state?.message && (
        <div className="mt-3 flex gap-2">
          <Button onClick={onConfirm} className="px-3 py-1.5 text-xs">
            <Check className="h-3.5 w-3.5" /> Confirm
          </Button>
          <Button variant="secondary" onClick={onCancel} className="px-3 py-1.5 text-xs">
            <X className="h-3.5 w-3.5" /> Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

export function AiAssistant({ fullPage = false, onClose }: { fullPage?: boolean; onClose?: () => void }) {
  const { businessId, business } = useAuth();
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [extracted, setExtracted] = useState<any | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [items, sending]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending || !businessId) return;
    setError('');
    setInput('');
    setItems((prev) => [...prev, { id: nextId(), role: 'user', content: message }]);
    setSending(true);
    try {
      const res = await api.aiChat(businessId, {
        conversationId: conversationId ?? undefined,
        message,
        language: lang,
      });
      setConversationId(res.conversationId);
      setItems((prev) => [
        ...prev,
        { id: nextId(), role: 'assistant', content: res.message, drafts: res.drafts ?? [] },
      ]);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function confirmDraft(msgId: string, item: DraftItem) {
    if (!businessId) return;
    const draftId = item.draft.id as string;
    try {
      await api.aiConfirmDraft(businessId, draftId, item.confirmToken);
      setItems((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, draftState: { ...(m.draftState ?? {}), [draftId]: { status: 'confirmed', message: 'Recorded successfully.' } } }
            : m,
        ),
      );
      await queryClient.invalidateQueries();
    } catch (err) {
      setItems((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, draftState: { ...(m.draftState ?? {}), [draftId]: { status: 'pending', message: apiErrorMessage(err) } } }
            : m,
        ),
      );
    }
  }

  async function cancelDraft(msgId: string, item: DraftItem) {
    if (!businessId) return;
    const draftId = item.draft.id as string;
    try {
      await api.aiCancelDraft(businessId, draftId);
      setItems((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, draftState: { ...(m.draftState ?? {}), [draftId]: { status: 'cancelled', message: 'Cancelled.' } } }
            : m,
        ),
      );
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file || !businessId) return;
    setScanning(true);
    setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] ?? '';
      const res = await api.aiParseDocument(businessId, {
        imageBase64: base64,
        mimeType: file.type || 'image/jpeg',
        language: lang,
      });
      setExtracted(res);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setScanning(false);
    }
  }

  function useExtracted() {
    if (!extracted) return;
    const lines = (extracted.items ?? [])
      .filter((it: any) => it.rawName)
      .map((it: any) => {
        const parts = [it.quantity ?? '?', it.unit ?? '', it.rawName];
        if (it.unitCost != null) parts.push(`@ ${it.unitCost}`);
        return parts.join(' ').trim();
      });
    const text = `Please create a purchase draft from this document. Supplier: ${extracted.supplierName ?? 'unknown'}. Items: ${lines.join('; ')}. Review with me if anything is unclear.`;
    setExtracted(null);
    void send(text);
  }

  function startVoice() {
    const w = window as any;
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Recognition) {
      setError('Voice input is not supported in this browser.');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = lang === 'rw' ? 'rw-RW' : lang === 'fr' ? 'fr-FR' : 'en-US';
    recognition.interimResults = false;
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) void send(transcript);
    };
    recognition.onerror = () => setError('Voice input failed.');
    recognition.start();
  }

  function newChat() {
    setConversationId(null);
    setItems([]);
    setError('');
    setExtracted(null);
  }

  const suggestions = SUGGESTIONS[lang] ?? SUGGESTIONS.en;

  return (
    <div className={`flex flex-col ${fullPage ? 'h-[calc(100vh-9rem)]' : 'h-full'}`}>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold">{t('ai.title')}</p>
            <p className="text-xs text-slate-400">{business?.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" onClick={newChat} className="px-2 py-1.5 text-xs">
            <Plus className="h-3.5 w-3.5" /> {t('ai.new_chat')}
          </Button>
          {onClose && (
            <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {items.length === 0 && (
          <div className="py-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600 dark:bg-brand-900/40">
              <Bot className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium">{t('ai.ask_anything')}</p>
            <div className="mt-4 grid gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-left text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {items.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm ${
                m.role === 'user'
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
              }`}
            >
              <p className="whitespace-pre-wrap">{m.content}</p>
              {m.drafts?.map((d) => (
                <DraftCard
                  key={String(d.draft.id)}
                  item={d}
                  state={m.draftState?.[String(d.draft.id)]}
                  onConfirm={() => void confirmDraft(m.id, d)}
                  onCancel={() => void cancelDraft(m.id, d)}
                />
              ))}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Spinner /> {t('ai.thinking')}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {extracted && (
        <div className="mx-4 mb-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-800 dark:bg-amber-900/20">
          <div className="mb-1 flex items-center justify-between">
            <strong>{t('ai.review_extracted')}</strong>
            <button onClick={() => setExtracted(null)} className="text-slate-400">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ul className="max-h-32 space-y-1 overflow-y-auto">
            {(extracted.items ?? []).map((it: any, i: number) => (
              <li key={i} className={it.uncertain ? 'text-red-600' : ''}>
                {it.rawName ?? '?'} — {it.quantity ?? '?'} {it.unit ?? ''} @ {it.unitCost ?? '?'}
                {it.uncertain ? ' (unclear)' : ''}
                {it.matches?.length ? ` · matches: ${it.matches.map((m: any) => m.name).join(', ')}` : ''}
              </li>
            ))}
          </ul>
          <Button onClick={useExtracted} className="mt-2 px-3 py-1.5 text-xs">
            Send to assistant as purchase
          </Button>
        </div>
      )}

      {error && <p className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={scanning} title={t('ai.scan_invoice')} className="px-2.5">
            {scanning ? <Spinner /> : <ImagePlus className="h-4 w-4" />}
          </Button>
          <Button variant="secondary" onClick={startVoice} title={t('ai.voice_input')} className="px-2.5">
            <Mic className="h-4 w-4" />
          </Button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder={t('ai.placeholder')}
            className="input flex-1"
          />
          <Button onClick={() => void send(input)} disabled={sending || !input.trim()} className="px-3">
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
