import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDateTime, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorText,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  StatCard,
  Textarea,
} from '../components/ui';

interface UserForm {
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  suspended: boolean;
  reason: string;
  password: string;
}

interface PlanForm {
  id?: string;
  code: string;
  name: string;
  description: string;
  monthlyPrice: string;
  quarterlyPrice: string;
  semiAnnualPrice: string;
  yearlyPrice: string;
  graceDays: string;
  limits: string;
  features: string;
  isActive: boolean;
  sortOrder: string;
}

const emptyPlanForm: PlanForm = {
  code: '',
  name: '',
  description: '',
  monthlyPrice: '0',
  quarterlyPrice: '',
  semiAnnualPrice: '',
  yearlyPrice: '',
  graceDays: '14',
  limits: '{"maxProducts": null, "maxEmployees": null, "maxBranches": null, "maxDevices": null, "aiRequestsPerMonth": null}',
  features: '',
  isActive: true,
  sortOrder: '0',
};

export function Admin() {
  const { user } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [userSearch, setUserSearch] = useState('');

  const [editUser, setEditUser] = useState<any | null>(null);
  const [userForm, setUserForm] = useState<UserForm>({
    name: '',
    email: '',
    isPlatformAdmin: false,
    suspended: false,
    reason: '',
    password: '',
  });

  const [planModal, setPlanModal] = useState<PlanForm | null>(null);
  const [planError, setPlanError] = useState('');
  const [subModal, setSubModal] = useState<any | null>(null);
  const [subForm, setSubForm] = useState({
    planId: '',
    months: '1',
    customMonthlyPrice: '',
    customPriceNote: '',
    currentPeriodEnd: '',
    status: 'ACTIVE',
  });
  const [payModal, setPayModal] = useState<any | null>(null);
  const [payForm, setPayForm] = useState({
    planId: '',
    months: '1',
    amount: '',
    method: 'CASH',
    reference: '',
    note: '',
  });
  const [paymentModal, setPaymentModal] = useState<{ payment: any; mode: 'confirm' | 'message' } | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    message: '',
    sendEmail: true,
    sendWhatsApp: true,
  });
  const [waTest, setWaTest] = useState({ phone: '', message: 'Hello from BenixMS — WhatsApp test message.' });
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [ticketSending, setTicketSending] = useState(false);

  const { data: overview, isLoading } = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.adminOverview() });
  const { data: businesses = [] } = useQuery({ queryKey: ['admin-businesses'], queryFn: () => api.adminListBusinesses() });
  const { data: users = [] } = useQuery({
    queryKey: ['admin-users', userSearch],
    queryFn: () => api.adminListUsers({ search: userSearch || undefined }),
  });
  const { data: plans = [] } = useQuery({ queryKey: ['admin-plans'], queryFn: () => api.adminListPlans() });
  const { data: payments = [] } = useQuery({ queryKey: ['admin-payments'], queryFn: () => api.adminPayments() });
  const { data: emails = [] } = useQuery({ queryKey: ['admin-emails'], queryFn: () => api.adminEmails() });
  const { data: aiUsage } = useQuery({ queryKey: ['admin-ai'], queryFn: () => api.adminAiUsage() });
  const { data: auditLogs = [] } = useQuery({ queryKey: ['admin-audit'], queryFn: () => api.adminAuditLogs() });
  const { data: waLogs = [] } = useQuery({ queryKey: ['admin-wa-logs'], queryFn: () => api.adminWhatsAppLogs() });
  const { data: tickets = [] } = useQuery({ queryKey: ['admin-support-tickets'], queryFn: () => api.adminSupportTickets() });
  const { data: aiBalance } = useQuery({ queryKey: ['admin-ai-balance'], queryFn: () => api.adminAiBalance(), refetchInterval: 60000 });

  const balanceTotal = (aiBalance?.balances ?? []).reduce((sum: number, b: any) => sum + Number(b.totalBalance ?? 0), 0);
  const aiBalanceProblem = aiBalance && (!aiBalance.ok || aiBalance.isAvailable === false || balanceTotal <= 0);

  async function sendTicketReply() {
    if (!selectedTicket || !ticketReply.trim()) return;
    setTicketSending(true);
    try {
      await run(async () => {
        await api.adminReplySupportTicket(selectedTicket.id, { message: ticketReply.trim() });
        setSelectedTicket(null);
        setTicketReply('');
        setNotice('Support reply sent by email/WhatsApp and in-app notification.');
      });
    } finally {
      setTicketSending(false);
    }
  }

  async function setTicketStatus(ticket: any, status: string) {
    await run(() => api.adminUpdateSupportTicketStatus(ticket.id, status));
    setSelectedTicket((prev: any) => (prev && prev.id === ticket.id ? { ...prev, status } : prev));
  }

  if (!user?.isPlatformAdmin) {
    return <EmptyState title="Administrator access required" />;
  }

  const refresh = () => void qc.invalidateQueries();

  async function run(action: () => Promise<void>) {
    try {
      setError('');
      await action();
      refresh();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  async function toggleSuspend(b: any) {
    await run(() => api.adminSuspendBusiness(b.id, { suspended: !b.suspended }));
  }

  async function toggleAdmin(u: any) {
    await run(() => api.adminUpdateUser(u.id, { isPlatformAdmin: !u.isPlatformAdmin }));
  }

  async function toggleUserSuspended(u: any) {
    await run(() => api.adminUpdateUser(u.id, { suspended: !u.suspended }));
  }

  function openEditUser(u: any) {
    setError('');
    setEditUser(u);
    setUserForm({
      name: u.name ?? '',
      email: u.email ?? '',
      isPlatformAdmin: Boolean(u.isPlatformAdmin),
      suspended: Boolean(u.suspended),
      reason: u.suspendedReason ?? '',
      password: '',
    });
  }

  async function saveUser() {
    if (!editUser) return;
    await run(async () => {
      await api.adminUpdateUser(editUser.id, {
        name: userForm.name,
        email: userForm.email,
        isPlatformAdmin: userForm.isPlatformAdmin,
        suspended: userForm.suspended,
        reason: userForm.reason || undefined,
        ...(userForm.password ? { password: userForm.password } : {}),
      });
      setEditUser(null);
    });
  }

  function openNewPlan() {
    setPlanError('');
    setPlanModal({ ...emptyPlanForm });
  }

  function openEditPlan(plan: any) {
    setPlanError('');
    setPlanModal({
      id: plan.id,
      code: plan.code ?? '',
      name: plan.name ?? '',
      description: plan.description ?? '',
      monthlyPrice: String(Number(plan.monthlyPrice ?? 0)),
      quarterlyPrice: plan.quarterlyPrice != null ? String(Number(plan.quarterlyPrice)) : '',
      semiAnnualPrice: plan.semiAnnualPrice != null ? String(Number(plan.semiAnnualPrice)) : '',
      yearlyPrice: plan.yearlyPrice != null ? String(Number(plan.yearlyPrice)) : '',
      graceDays: String(plan.graceDays ?? 14),
      limits: JSON.stringify(plan.limits ?? {}, null, 2),
      features: (plan.features ?? []).join(', '),
      isActive: plan.isActive !== false,
      sortOrder: String(plan.sortOrder ?? 0),
    });
  }

  async function savePlan() {
    if (!planModal) return;
    setPlanError('');
    let limits: unknown;
    try {
      limits = JSON.parse(planModal.limits || '{}');
    } catch {
      setPlanError('Limits must be valid JSON.');
      return;
    }
    const payload = {
      code: planModal.code,
      name: planModal.name,
      description: planModal.description || undefined,
      monthlyPrice: Number(planModal.monthlyPrice || 0),
      quarterlyPrice: planModal.quarterlyPrice === '' ? null : Number(planModal.quarterlyPrice),
      semiAnnualPrice: planModal.semiAnnualPrice === '' ? null : Number(planModal.semiAnnualPrice),
      yearlyPrice: planModal.yearlyPrice === '' ? null : Number(planModal.yearlyPrice),
      graceDays: Number(planModal.graceDays || 14),
      limits,
      features: planModal.features
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean),
      isActive: planModal.isActive,
      sortOrder: Number(planModal.sortOrder || 0),
    };
    try {
      if (planModal.id) await api.adminUpdatePlan(planModal.id, payload);
      else await api.adminCreatePlan(payload);
      setPlanModal(null);
      refresh();
    } catch (err) {
      setPlanError(apiErrorMessage(err));
    }
  }

  function openSub(b: any) {
    setError('');
    setSubModal(b);
    setSubForm({
      planId: b.subscription?.planId ?? plans[0]?.id ?? '',
      months: '',
      customMonthlyPrice:
        b.subscription?.customMonthlyPrice != null ? String(b.subscription.customMonthlyPrice) : '',
      customPriceNote: b.subscription?.customPriceNote ?? '',
      currentPeriodEnd: '',
      status: b.subscription?.status ?? 'ACTIVE',
    });
  }

  async function saveSubscription() {
    if (!subModal) return;
    await run(async () => {
      await api.adminUpdateBusinessSubscription(subModal.id, {
        planId: subForm.planId || undefined,
        status: subForm.status,
        ...(subForm.months && !subForm.currentPeriodEnd ? { months: Number(subForm.months) } : {}),
        ...(subForm.currentPeriodEnd ? { currentPeriodEnd: subForm.currentPeriodEnd } : {}),
        customMonthlyPrice: subForm.customMonthlyPrice === '' ? null : Number(subForm.customMonthlyPrice),
        customPriceNote: subForm.customPriceNote || null,
      });
      setSubModal(null);
      setNotice('Subscription updated.');
    });
  }

  function openPay(b: any) {
    setError('');
    setPayModal(b);
    setPayForm({
      planId: b.subscription?.planId ?? plans[0]?.id ?? '',
      months: '1',
      amount: '',
      method: 'CASH',
      reference: '',
      note: '',
    });
  }

  async function createManualPayment() {
    if (!payModal) return;
    await run(async () => {
      const payment = await api.adminCreateManualPayment(payModal.id, {
        planId: payForm.planId || undefined,
        months: Number(payForm.months || 1),
        ...(payForm.amount !== '' ? { amount: Number(payForm.amount) } : {}),
        method: payForm.method,
        reference: payForm.reference || undefined,
        note: payForm.note || undefined,
      });
      setPayModal(null);
      setNotice(`Manual payment ${payment.providerReference} recorded as PENDING. Confirm it to activate the plan and send the message.`);
    });
  }

  function openPaymentAction(payment: any, mode: 'confirm' | 'message') {
    setError('');
    setPaymentModal({ payment, mode });
    setPaymentForm({
      message:
        mode === 'confirm'
          ? ''
          : `Hello ${payment.business?.name ?? 'there'}, this is a follow-up about your payment of ${Number(payment.amount).toLocaleString()} ${payment.currency} for the ${payment.plan?.name ?? ''} plan. Thank you for using BenixMS.`,
      sendEmail: true,
      sendWhatsApp: true,
    });
  }

  async function submitPaymentAction() {
    if (!paymentModal) return;
    const { payment, mode } = paymentModal;
    await run(async () => {
      const payload = {
        message: paymentForm.message.trim() || undefined,
        sendEmail: paymentForm.sendEmail,
        sendWhatsApp: paymentForm.sendWhatsApp,
      };
      const res =
        mode === 'confirm'
          ? await api.adminConfirmPayment(payment.id, payload)
          : await api.adminSendPaymentMessage(payment.id, payload);
      setPaymentModal(null);
      const messaging = res.messaging ?? res;
      const waStatus = messaging?.whatsapp?.status ?? '—';
      const emailStatus = messaging?.email?.queued ? 'queued' : messaging?.email?.error ?? 'skipped';
      setNotice(
        mode === 'confirm'
          ? `Payment confirmed and subscription activated. Message: email ${emailStatus}, WhatsApp ${waStatus}.`
          : `Message sent. Email ${emailStatus}, WhatsApp ${waStatus}.`,
      );
    });
  }

  async function cancelPayment(payment: any) {
    if (!confirm(`Cancel payment ${payment.providerReference}?`)) return;
    await run(() => api.adminCancelPayment(payment.id));
  }

  async function testWhatsApp() {
    await run(async () => {
      const res = await api.adminTestWhatsApp(waTest);
      setNotice(res.sent ? `WhatsApp test sent (${res.providerId ?? 'ok'}).` : `WhatsApp test skipped/failed: ${res.skipped ?? res.error ?? res.status}`);
    });
  }

  const fmt = (n: any) => formatMoney(Number(n ?? 0), 'RWF');

  return (
    <div>
      <PageHeader
        title="Admin Dashboard"
        actions={
          <Button variant="secondary" onClick={() => openNewPlan()}>
            New plan
          </Button>
        }
      />
      {notice && <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</p>}
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      {aiBalanceProblem && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">DeepSeek AI balance alert (admin only)</p>
          <p className="text-xs">
            {!aiBalance?.configured
              ? 'DEEPSEEK_API_KEY is not configured.'
              : !aiBalance?.ok
                ? `Balance check failed: ${aiBalance?.error ?? 'unknown error'}`
                : `The DeepSeek account is unavailable or out of balance${balanceTotal > 0 ? ` (${balanceTotal.toLocaleString()})` : ''}. Top up DeepSeek to restore AI responses. Users only see a generic “AI temporarily unavailable — contact support” message.`}
          </p>
        </div>
      )}

      {isLoading || !overview ? (
        <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>
      ) : (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total businesses" value={String(overview.totalBusinesses)} />
          <StatCard label="Total users" value={String(overview.totalUsers ?? '—')} tone="blue" />
          <StatCard label="Active subscriptions" value={String(overview.activeSubscriptions)} tone="green" />
          <StatCard label="Pending payments" value={String(overview.pendingPayments ?? 0)} tone="amber" />
          <StatCard label="Platform revenue" value={String(overview.platformRevenue)} tone="green" />
          <StatCard label="AI requests" value={String(overview.aiRequests)} hint={`tokens in ${overview.aiTokensIn} / out ${overview.aiTokensOut}`} tone="amber" />
          <StatCard label="WhatsApp" value={overview.whatsappConfigured ? 'Configured' : 'Not configured'} tone={overview.whatsappConfigured ? 'green' : 'slate'} />
          <StatCard label="Flutterwave" value={overview.flutterwaveConfigured ? 'Configured' : 'Not configured'} tone={overview.flutterwaveConfigured ? 'green' : 'slate'} />
          <StatCard label="Open support tickets" value={String(overview.openTickets ?? (tickets as any[]).filter((t) => t.status !== 'CLOSED').length)} tone={(overview.openTickets ?? 0) > 0 ? 'amber' : 'slate'} />
          <StatCard label="DeepSeek balance" value={aiBalance?.ok ? `${balanceTotal.toLocaleString()} ${aiBalance.balances?.[0]?.currency ?? ''}` : aiBalance?.configured ? 'Error' : 'Not configured'} hint={aiBalanceProblem ? 'Admin-only alert — check balance' : undefined} tone={aiBalanceProblem ? 'red' : 'green'} />
          <StatCard label="Emails logged" value={String(overview.emailCount ?? emails.length)} tone="slate" />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-x-auto xl:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Users</h2>
            <Input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name or email…"
              className="max-w-xs py-1.5 text-xs"
            />
          </div>
          {users.length === 0 ? <EmptyState title="No users" /> : (
            <table className="table min-w-[860px]">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Businesses (plan)</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u: any) => (
                  <tr key={u.id}>
                    <td>
                      <p className="font-medium">{u.name}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="text-xs">
                      {(u.memberships ?? []).length === 0
                        ? '—'
                        : (u.memberships ?? []).map((m: any) => (
                            <div key={m.business.id}>
                              {m.business.name}
                              {m.business.subscription
                                ? ` — ${m.business.subscription.plan.name}${m.business.subscription.customMonthlyPrice != null ? ` @ ${Number(m.business.subscription.customMonthlyPrice).toLocaleString()}/mo` : ''}`
                                : ''}
                            </div>
                          ))}
                    </td>
                    <td className="text-xs">
                      {(u.memberships ?? []).map((m: any) => `${m.business.name}: ${m.role}`).join(', ') || '—'}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {u.isPlatformAdmin && <Badge tone="blue">Admin</Badge>}
                        {u.suspended && <Badge tone="red">Suspended</Badge>}
                        {!u.isPlatformAdmin && !u.suspended && <Badge tone="green">Active</Badge>}
                      </div>
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openEditUser(u)}>Edit</Button>
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void toggleAdmin(u)}>
                          {u.isPlatformAdmin ? 'Remove admin' : 'Make admin'}
                        </Button>
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void toggleUserSuspended(u)}>
                          {u.suspended ? 'Reactivate' : 'Suspend'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto xl:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Businesses &amp; plans</h2>
          {businesses.length === 0 ? <EmptyState title="No businesses" /> : (
            <table className="table min-w-[920px]">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Plan</th>
                  <th>Custom price</th>
                  <th>Period end</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {businesses.map((b: any) => (
                  <tr key={b.id}>
                    <td>
                      <p className="font-medium">
                        {b.name} {b.suspended && <Badge tone="red">{t('admin.suspended')}</Badge>}
                      </p>
                      <p className="text-xs text-slate-400">
                        {b.email ?? '—'} {b.phone ? `· ${b.phone}` : ''}
                      </p>
                    </td>
                    <td>{b.subscription?.plan ?? '—'}</td>
                    <td className="text-xs">
                      {b.subscription?.customMonthlyPrice != null
                        ? `${fmt(b.subscription.customMonthlyPrice)} / month`
                        : 'Plan default'}
                      {b.subscription?.customPriceNote && (
                        <div className="text-slate-400">{b.subscription.customPriceNote}</div>
                      )}
                    </td>
                    <td className="text-xs">
                      {b.subscription?.currentPeriodEnd
                        ? new Date(b.subscription.currentPeriodEnd).toLocaleDateString()
                        : '—'}
                    </td>
                    <td>
                      <Badge tone={b.subscription?.status === 'ACTIVE' ? 'green' : b.subscription ? 'yellow' : 'gray'}>
                        {b.subscription?.status ?? 'none'}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openSub(b)}>Plan / price</Button>
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openPay(b)}>Manual payment</Button>
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void toggleSuspend(b)}>
                          {b.suspended ? t('admin.reactivate') : t('admin.suspend')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">Subscription plans</h2>
          {plans.length === 0 ? <EmptyState title="No plans" /> : (
            <table className="table min-w-[520px]">
              <thead>
                <tr><th>Code</th><th>Name</th><th className="text-right">Monthly</th><th className="text-right">Yearly</th><th>Active</th><th /></tr>
              </thead>
              <tbody>
                {plans.map((p: any) => (
                  <tr key={p.id}>
                    <td className="text-xs">{p.code}</td>
                    <td>{p.name}</td>
                    <td className="text-right">{fmt(p.monthlyPrice)}</td>
                    <td className="text-right">{p.yearlyPrice != null ? fmt(p.yearlyPrice) : '—'}</td>
                    <td><Badge tone={p.isActive ? 'green' : 'gray'}>{p.isActive ? 'active' : 'inactive'}</Badge></td>
                    <td className="text-right">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openEditPlan(p)}>Edit</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">Payment transactions</h2>
          {payments.length === 0 ? <EmptyState title="No payments yet" /> : (
            <table className="table min-w-[680px]">
              <thead>
                <tr><th>Reference</th><th>Business</th><th>Provider</th><th>Status</th><th className="text-right">Amount</th><th className="text-right">Actions</th></tr>
              </thead>
              <tbody>
                {payments.slice(0, 30).map((p: any) => (
                  <tr key={p.id}>
                    <td className="text-xs">{p.providerReference}</td>
                    <td>{p.business?.name}<div className="text-[11px] text-slate-400">{p.plan?.name} · {p.months} mo</div></td>
                    <td className="text-xs">{p.provider}</td>
                    <td><Badge tone={p.status === 'PAID' ? 'green' : p.status === 'FAILED' || p.status === 'CANCELLED' ? 'red' : 'yellow'}>{p.status}</Badge></td>
                    <td className="text-right">{Number(p.amount).toLocaleString()} {p.currency}</td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {p.status === 'PENDING' && (
                          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openPaymentAction(p, 'confirm')}>
                            Confirm
                          </Button>
                        )}
                        {p.status === 'PENDING' && (
                          <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => void cancelPayment(p)}>
                            Cancel
                          </Button>
                        )}
                        {p.status === 'PAID' && (
                          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openPaymentAction(p, 'message')}>
                            Send message
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto xl:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Support tickets</h2>
          {tickets.length === 0 ? <EmptyState title="No support tickets yet" /> : (
            <table className="table min-w-[720px]">
              <thead><tr><th>Ticket</th><th>From</th><th>Subject</th><th>Status</th><th>Updated</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {tickets.slice(0, 30).map((ticket: any) => (
                  <tr key={ticket.id}>
                    <td className="text-xs font-medium">{ticket.number}</td>
                    <td className="text-xs">{ticket.name}<div className="text-slate-400">{ticket.email}{ticket.phone ? ` · ${ticket.phone}` : ''}</div></td>
                    <td>{ticket.subject}</td>
                    <td><Badge tone={ticket.status === 'CLOSED' ? 'gray' : ticket.status === 'ANSWERED' ? 'green' : 'yellow'}>{ticket.status}</Badge></td>
                    <td className="text-xs">{formatDateTime(ticket.updatedAt)}</td>
                    <td className="text-right">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => { setSelectedTicket(ticket); setTicketReply(''); }}>Open</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto xl:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">WhatsApp messages</h2>
          <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <Input value={waTest.phone} onChange={(e) => setWaTest({ ...waTest, phone: e.target.value })} placeholder="Phone, e.g. 0788123456" />
            <Input value={waTest.message} onChange={(e) => setWaTest({ ...waTest, message: e.target.value })} placeholder="Test message" />
            <Button variant="secondary" onClick={() => void testWhatsApp()} disabled={!waTest.phone}>Send test</Button>
          </div>
          {waLogs.length === 0 ? <EmptyState title="No WhatsApp messages yet" /> : (
            <table className="table min-w-[620px]">
              <thead><tr><th>When</th><th>To</th><th>Status</th><th>Related</th><th>Message / error</th></tr></thead>
              <tbody>
                {waLogs.slice(0, 20).map((l: any) => (
                  <tr key={l.id}>
                    <td className="text-xs">{formatDateTime(l.createdAt)}</td>
                    <td className="text-xs">{l.toPhone}</td>
                    <td><Badge tone={l.status === 'SENT' || l.status === 'DELIVERED' || l.status === 'READ' ? 'green' : l.status === 'FAILED' ? 'red' : 'yellow'}>{l.status}</Badge></td>
                    <td className="text-xs">{l.relatedType ?? '—'}</td>
                    <td className="text-xs">{l.error ? <span className="text-red-600">{l.error}</span> : l.message.slice(0, 120)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">Emails</h2>
          {emails.length === 0 ? <EmptyState title="No emails" /> : (
            <table className="table min-w-[420px]">
              <thead><tr><th>To</th><th>Template</th><th>Status</th><th className="text-right">Attempts</th></tr></thead>
              <tbody>
                {emails.slice(0, 20).map((e: any) => (
                  <tr key={e.id}>
                    <td className="text-xs">{e.toEmail}</td>
                    <td>{e.template}</td>
                    <td><Badge tone={e.status === 'SENT' ? 'green' : e.status === 'FAILED' ? 'red' : 'yellow'}>{e.status}</Badge></td>
                    <td className="text-right">{e.attempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">AI usage by tool</h2>
          {!aiUsage || aiUsage.byTool.length === 0 ? <EmptyState title="No AI usage yet" /> : (
            <table className="table min-w-[420px]">
              <thead><tr><th>Tool</th><th className="text-right">Calls</th><th className="text-right">Tokens in</th><th className="text-right">Tokens out</th></tr></thead>
              <tbody>
                {aiUsage.byTool.map((row: any) => (
                  <tr key={row.toolName}>
                    <td>{row.toolName}</td>
                    <td className="text-right">{row.count}</td>
                    <td className="text-right">{row.tokensIn}</td>
                    <td className="text-right">{row.tokensOut}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto xl:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Audit logs</h2>
          {auditLogs.length === 0 ? <EmptyState title="No audit logs" /> : (
            <table className="table min-w-[620px]">
              <thead><tr><th>When</th><th>Action</th><th>Entity</th><th>User</th></tr></thead>
              <tbody>
                {auditLogs.slice(0, 40).map((l: any) => (
                  <tr key={l.id}>
                    <td className="text-xs">{formatDateTime(l.createdAt)}</td>
                    <td>{l.action}</td>
                    <td className="text-xs">{l.entityType ?? ''}</td>
                    <td className="text-xs">{l.userId ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {/* Support ticket thread modal */}
      <Modal
        open={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        title={selectedTicket ? `Ticket ${selectedTicket.number} — ${selectedTicket.subject}` : 'Ticket'}
        wide
        footer={
          selectedTicket ? (
            <>
              <Button variant="secondary" onClick={() => setSelectedTicket(null)}>Close</Button>
              {selectedTicket.status !== 'CLOSED' ? (
                <Button variant="secondary" onClick={() => void setTicketStatus(selectedTicket, 'CLOSED')}>Mark closed</Button>
              ) : (
                <Button variant="secondary" onClick={() => void setTicketStatus(selectedTicket, 'OPEN')}>Reopen</Button>
              )}
              <Button loading={ticketSending} onClick={() => void sendTicketReply()} disabled={!ticketReply.trim()}>Send reply</Button>
            </>
          ) : <Button variant="secondary" onClick={() => setSelectedTicket(null)}>Close</Button>
        }
      >
        {selectedTicket && (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/50">
              <p><strong>{selectedTicket.name}</strong> · {selectedTicket.email}{selectedTicket.phone ? ` · ${selectedTicket.phone}` : ''}</p>
              <p className="text-slate-400">{formatDateTime(selectedTicket.createdAt)} · {selectedTicket.business?.name ?? 'No business'}</p>
            </div>
            <div className="max-h-[40vh] space-y-2 overflow-y-auto">
              <div className="rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
                <p className="mb-1 text-[11px] font-semibold text-slate-500">Customer</p>
                <p className="whitespace-pre-line">{selectedTicket.message}</p>
              </div>
              {(selectedTicket.messages ?? []).map((m: any) => (
                <div key={m.id} className={`rounded-lg p-3 text-sm ${m.senderType === 'ADMIN' ? 'bg-brand-50 dark:bg-brand-950/30' : 'bg-slate-100 dark:bg-slate-800'}`}>
                  <p className="mb-1 text-[11px] font-semibold text-slate-500">{m.senderType === 'ADMIN' ? 'Admin' : 'Customer'} · {formatDateTime(m.createdAt)}</p>
                  <p className="whitespace-pre-line">{m.body}</p>
                </div>
              ))}
            </div>
            {selectedTicket.status !== 'CLOSED' && (
              <Field label="Reply to customer" hint="Sent by email, WhatsApp (when phone available) and in-app notification.">
                <Textarea rows={4} value={ticketReply} onChange={(e) => setTicketReply(e.target.value)} />
              </Field>
            )}
          </div>
        )}
      </Modal>

      {/* Edit user modal */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={`Edit user — ${editUser?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button onClick={() => void saveUser()} disabled={!userForm.name.trim() || !userForm.email.trim()}>Save</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><Input value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={userForm.isPlatformAdmin} onChange={(e) => setUserForm({ ...userForm, isPlatformAdmin: e.target.checked })} />
            Platform administrator
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={userForm.suspended} onChange={(e) => setUserForm({ ...userForm, suspended: e.target.checked })} />
            Suspended (cannot log in)
          </label>
          {userForm.suspended && (
            <Field label="Suspension reason">
              <Input value={userForm.reason} onChange={(e) => setUserForm({ ...userForm, reason: e.target.value })} />
            </Field>
          )}
          <Field label="Reset password (optional)" hint="Minimum 8 characters. Leave blank to keep the current password.">
            <Input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* Plan modal */}
      <Modal
        open={Boolean(planModal)}
        onClose={() => setPlanModal(null)}
        title={planModal?.id ? `Edit plan — ${planModal.name}` : 'New plan'}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setPlanModal(null)}>Cancel</Button>
            <Button onClick={() => void savePlan()} disabled={!planModal?.code || !planModal?.name}>Save plan</Button>
          </>
        }
      >
        {planModal && (
          <div className="space-y-3">
            <ErrorText>{planError}</ErrorText>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code"><Input value={planModal.code} onChange={(e) => setPlanModal({ ...planModal, code: e.target.value })} /></Field>
              <Field label="Name"><Input value={planModal.name} onChange={(e) => setPlanModal({ ...planModal, name: e.target.value })} /></Field>
              <Field label="Description"><Input value={planModal.description} onChange={(e) => setPlanModal({ ...planModal, description: e.target.value })} /></Field>
              <Field label="Grace days"><Input type="number" min="0" value={planModal.graceDays} onChange={(e) => setPlanModal({ ...planModal, graceDays: e.target.value })} /></Field>
              <Field label="Monthly price"><Input type="number" min="0" value={planModal.monthlyPrice} onChange={(e) => setPlanModal({ ...planModal, monthlyPrice: e.target.value })} /></Field>
              <Field label="Quarterly price (optional)"><Input type="number" min="0" value={planModal.quarterlyPrice} onChange={(e) => setPlanModal({ ...planModal, quarterlyPrice: e.target.value })} /></Field>
              <Field label="Semi-annual price (optional)"><Input type="number" min="0" value={planModal.semiAnnualPrice} onChange={(e) => setPlanModal({ ...planModal, semiAnnualPrice: e.target.value })} /></Field>
              <Field label="Yearly price (optional)"><Input type="number" min="0" value={planModal.yearlyPrice} onChange={(e) => setPlanModal({ ...planModal, yearlyPrice: e.target.value })} /></Field>
              <Field label="Sort order"><Input type="number" value={planModal.sortOrder} onChange={(e) => setPlanModal({ ...planModal, sortOrder: e.target.value })} /></Field>
              <label className="flex items-center gap-2 pt-6 text-sm">
                <input type="checkbox" checked={planModal.isActive} onChange={(e) => setPlanModal({ ...planModal, isActive: e.target.checked })} />
                Active
              </label>
            </div>
            <Field label="Features (comma-separated)">
              <Input value={planModal.features} onChange={(e) => setPlanModal({ ...planModal, features: e.target.value })} />
            </Field>
            <Field label="Limits (JSON)" hint='Example: {"maxProducts": 500, "maxEmployees": 5, "maxBranches": 2, "maxDevices": 3, "aiRequestsPerMonth": 1000}'>
              <Textarea rows={5} value={planModal.limits} onChange={(e) => setPlanModal({ ...planModal, limits: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>

      {/* Subscription / custom price modal */}
      <Modal
        open={Boolean(subModal)}
        onClose={() => setSubModal(null)}
        title={`Plan & negotiated price — ${subModal?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSubModal(null)}>Cancel</Button>
            <Button onClick={() => void saveSubscription()}>Save subscription</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan">
              <Select value={subForm.planId} onChange={(e) => setSubForm({ ...subForm, planId: e.target.value })}>
                <option value="">—</option>
                {plans.map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={subForm.status} onChange={(e) => setSubForm({ ...subForm, status: e.target.value })}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="PAST_DUE">PAST_DUE</option>
                <option value="CANCELLED">CANCELLED</option>
              </Select>
            </Field>
            <Field label="Negotiated monthly price" hint="Leave empty to use the plan's list price. This price applies to this business only.">
              <Input
                type="number"
                min="0"
                step="any"
                value={subForm.customMonthlyPrice}
                onChange={(e) => setSubForm({ ...subForm, customMonthlyPrice: e.target.value })}
                placeholder="Plan default"
              />
            </Field>
            <Field label="Price note">
              <Input value={subForm.customPriceNote} onChange={(e) => setSubForm({ ...subForm, customPriceNote: e.target.value })} placeholder="e.g. Agreed promo rate until March" />
            </Field>
            <Field
              label="Extend by months"
              hint={`Extends from the later of now and current period end${subModal?.subscription?.currentPeriodEnd ? ` (currently ${new Date(subModal.subscription.currentPeriodEnd).toLocaleDateString()})` : ''}.`}
            >
              <Input type="number" min="1" value={subForm.months} placeholder="No change" onChange={(e) => setSubForm({ ...subForm, months: e.target.value })} disabled={Boolean(subForm.currentPeriodEnd)} />
            </Field>
            <Field label="Or set exact period end" hint="Leave empty to use the extension above.">
              <Input type="date" value={subForm.currentPeriodEnd} onChange={(e) => setSubForm({ ...subForm, currentPeriodEnd: e.target.value })} />
            </Field>
          </div>
        </div>
      </Modal>

      {/* Manual payment modal */}
      <Modal
        open={Boolean(payModal)}
        onClose={() => setPayModal(null)}
        title={`Record manual payment — ${payModal?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayModal(null)}>Cancel</Button>
            <Button onClick={() => void createManualPayment()}>Record payment (pending)</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Record money received outside Flutterwave (cash, mobile money, bank). The payment stays pending until you confirm it; confirmation activates the plan and sends the user the message.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan">
              <Select value={payForm.planId} onChange={(e) => setPayForm({ ...payForm, planId: e.target.value })}>
                <option value="">—</option>
                {plans.map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Months">
              <Input type="number" min="1" value={payForm.months} onChange={(e) => setPayForm({ ...payForm, months: e.target.value })} />
            </Field>
            <Field label="Amount" hint="Leave empty to use this business's negotiated price or plan price.">
              <Input type="number" min="0" step="any" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} placeholder="Auto" />
            </Field>
            <Field label="Method">
              <Select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
                <option value="CASH">Cash</option>
                <option value="MOBILE_MONEY">Mobile money</option>
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="CARD">Card</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
            <Field label="Reference (optional)">
              <Input value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} placeholder="e.g. receipt number" />
            </Field>
            <Field label="Note (optional)">
              <Input value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} />
            </Field>
          </div>
        </div>
      </Modal>

      {/* Confirm payment / send message modal */}
      <Modal
        open={Boolean(paymentModal)}
        onClose={() => setPaymentModal(null)}
        title={
          paymentModal?.mode === 'confirm'
            ? `Confirm payment — ${paymentModal?.payment?.business?.name ?? ''}`
            : `Send message — ${paymentModal?.payment?.business?.name ?? ''}`
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaymentModal(null)}>Cancel</Button>
            <Button onClick={() => void submitPaymentAction()}>
              {paymentModal?.mode === 'confirm' ? 'Confirm & send message' : 'Send message'}
            </Button>
          </>
        }
      >
        {paymentModal && (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/50">
              <p>Business: <strong>{paymentModal.payment.business?.name}</strong></p>
              <p>
                Amount: <strong>{Number(paymentModal.payment.amount).toLocaleString()} {paymentModal.payment.currency}</strong> ·{' '}
                {paymentModal.payment.plan?.name} · {paymentModal.payment.months} month(s)
              </p>
              <p>Reference: {paymentModal.payment.providerReference}</p>
            </div>
            <Field label="Message to the user" hint="Leave blank to use the standard confirmation message. Sent by email and WhatsApp when available.">
              <Textarea
                rows={5}
                value={paymentForm.message}
                onChange={(e) => setPaymentForm({ ...paymentForm, message: e.target.value })}
                placeholder="Leave blank for the standard confirmation message"
              />
            </Field>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={paymentForm.sendEmail} onChange={(e) => setPaymentForm({ ...paymentForm, sendEmail: e.target.checked })} />
                Send email
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={paymentForm.sendWhatsApp} onChange={(e) => setPaymentForm({ ...paymentForm, sendWhatsApp: e.target.checked })} />
                Send WhatsApp
              </label>
            </div>
            {overview && !overview.whatsappConfigured && paymentForm.sendWhatsApp && (
              <p className="text-xs text-amber-600">
                WhatsApp is not configured yet — add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the server. See docs/WHATSAPP.md.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
