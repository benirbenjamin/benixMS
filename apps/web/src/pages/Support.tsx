import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, Mail, MessageCircle, Plus, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDateTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui';

export function Support() {
  const { businessId, user, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [ticketForm, setTicketForm] = useState({ subject: '', message: '', phone: business?.phone ?? '' });
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ['support-tickets', businessId],
    queryFn: () => api.listSupportTickets(businessId!),
    enabled: Boolean(businessId),
  });

  const selected = (tickets as any[]).find((x) => x.id === selectedId) ?? null;

  const createMut = useMutation({
    mutationFn: () =>
      api.createSupportTicket(businessId!, {
        subject: ticketForm.subject.trim(),
        message: ticketForm.message.trim(),
        phone: ticketForm.phone.trim() || undefined,
      }),
    onSuccess: (ticket: any) => {
      setCreateOpen(false);
      setTicketForm({ subject: '', message: '', phone: business?.phone ?? '' });
      setSelectedId(ticket.id);
      setError('');
      void qc.invalidateQueries({ queryKey: ['support-tickets'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const replyMut = useMutation({
    mutationFn: () => api.replySupportTicket(businessId!, selected.id, { message: reply.trim() }),
    onSuccess: () => {
      setReply('');
      setError('');
      void qc.invalidateQueries({ queryKey: ['support-tickets'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  return (
    <div>
      <PageHeader
        title={t('public.support_title')}
        subtitle={t('public.support_subtitle')}
        actions={
          <Button onClick={() => { setError(''); setCreateOpen(true); }}>
            <Plus className="h-4 w-4" /> {t('public.new_ticket')}
          </Button>
        }
      />
      {error && !createOpen && !selected && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <a href="mailto:benirabok@gmail.com" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900">
          <Mail className="h-4 w-4 text-brand-600" /> benirabok@gmail.com
        </a>
        <a href="https://wa.me/250783987223" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900">
          <MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp: 0783 987 223
        </a>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <LifeBuoy className="h-4 w-4 text-amber-600" /> {user?.email}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner className="h-6 w-6" /></div>
      ) : (tickets as any[]).length === 0 ? (
        <EmptyState title={t('public.no_tickets')} message={t('public.no_tickets_hint')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="divide-y divide-slate-100 p-0 dark:divide-slate-800 lg:col-span-1">
            {(tickets as any[]).map((ticket) => (
              <button
                key={ticket.id}
                onClick={() => { setSelectedId(ticket.id); setError(''); }}
                className={`block w-full p-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${selectedId === ticket.id ? 'bg-brand-50/70 dark:bg-brand-950/30' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{ticket.subject}</p>
                  <Badge tone={ticket.status === 'CLOSED' ? 'gray' : ticket.status === 'ANSWERED' ? 'green' : 'yellow'}>
                    {ticket.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-400">{ticket.number} · {formatDateTime(ticket.updatedAt)}</p>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500">{ticket.message}</p>
              </button>
            ))}
          </Card>

          <Card className="lg:col-span-2">
            {!selected ? (
              <EmptyState title={t('public.select_ticket')} />
            ) : (
              <div className="flex h-full flex-col">
                <div className="mb-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold">{selected.subject}</h2>
                    <Badge tone={selected.status === 'CLOSED' ? 'gray' : selected.status === 'ANSWERED' ? 'green' : 'yellow'}>
                      {selected.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-400">{selected.number} · {formatDateTime(selected.createdAt)}</p>
                </div>
                <div className="max-h-[45vh] flex-1 space-y-3 overflow-y-auto pr-1">
                  <div className="rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800">
                    <p className="mb-1 text-[11px] font-semibold text-slate-500">{t('public.you')}</p>
                    <p className="whitespace-pre-line">{selected.message}</p>
                  </div>
                  {(selected.messages ?? []).map((m: any) => (
                    <div
                      key={m.id}
                      className={`rounded-xl p-3 text-sm ${
                        m.senderType === 'ADMIN'
                          ? 'bg-brand-50 dark:bg-brand-950/30'
                          : 'bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      <p className="mb-1 text-[11px] font-semibold text-slate-500">
                        {m.senderType === 'ADMIN' ? 'BenixMS Support' : t('public.you')} · {formatDateTime(m.createdAt)}
                      </p>
                      <p className="whitespace-pre-line">{m.body}</p>
                    </div>
                  ))}
                </div>
                {selected.status !== 'CLOSED' ? (
                  <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <ErrorText>{error}</ErrorText>
                    <Textarea
                      rows={3}
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      placeholder={t('public.reply_ticket')}
                    />
                    <Button
                      className="mt-2"
                      loading={replyMut.isPending}
                      onClick={() => replyMut.mutate()}
                      disabled={!reply.trim()}
                    >
                      <Send className="h-4 w-4" /> {t('common.send')}
                    </Button>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-400">{t('public.ticket_closed')}</p>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('public.new_ticket')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button
              loading={createMut.isPending}
              onClick={() => createMut.mutate()}
              disabled={!ticketForm.subject.trim() || !ticketForm.message.trim()}
            >
              {t('public.submit_ticket')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <Field label={t('public.ticket_subject')}>
            <Input value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} />
          </Field>
          <Field label={t('public.contact_phone')}>
            <Input value={ticketForm.phone} onChange={(e) => setTicketForm({ ...ticketForm, phone: e.target.value })} placeholder="0783…" />
          </Field>
          <Field label={t('public.ticket_message')}>
            <Textarea rows={4} value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
