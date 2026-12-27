import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDateTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, PageHeader, Spinner, StatCard } from '../components/ui';

export function Admin() {
  const { user } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [smtp, setSmtp] = useState('');
  async function toggleSuspend(b: any) {
    try {
      await api.adminSuspendBusiness(b.id, { suspended: !b.suspended });
      await qc.invalidateQueries({ queryKey: ['admin-businesses'] });
    } catch (err) {
      setSmtp(apiErrorMessage(err));
    }
  }
  if (!user?.isPlatformAdmin) {
    return <EmptyState title="Administrator access required" />;
  }

  const { data: overview, isLoading } = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.adminOverview() });
  const { data: businesses = [] } = useQuery({ queryKey: ['admin-businesses'], queryFn: () => api.adminListBusinesses() });
  const { data: payments = [] } = useQuery({ queryKey: ['admin-payments'], queryFn: () => api.adminPayments() });
  const { data: emails = [] } = useQuery({ queryKey: ['admin-emails'], queryFn: () => api.adminEmails() });
  const { data: aiUsage } = useQuery({ queryKey: ['admin-ai'], queryFn: () => api.adminAiUsage() });
  const { data: auditLogs = [] } = useQuery({ queryKey: ['admin-audit'], queryFn: () => api.adminAuditLogs() });

  async function testSmtp() {
    try {
      const res = await api.adminTestSmtp();
      setSmtp(res.ok ? 'SMTP connection OK' : `SMTP failed: ${res.error}`);
    } catch (err) {
      setSmtp(apiErrorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader title="Admin Dashboard" actions={<Button variant="secondary" onClick={() => void testSmtp()}>Test SMTP</Button>} />
      {smtp && <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">{smtp}</p>}
      {isLoading || !overview ? (
        <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>
      ) : (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total businesses" value={String(overview.totalBusinesses)} />
          <StatCard label="Active subscriptions" value={String(overview.activeSubscriptions)} tone="green" />
          <StatCard label="Platform revenue" value={String(overview.platformRevenue)} tone="green" />
          <StatCard label="AI requests" value={String(overview.aiRequests)} hint={`tokens in ${overview.aiTokensIn} / out ${overview.aiTokensOut}`} tone="amber" />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">Businesses</h2>
          {businesses.length === 0 ? <EmptyState title="No businesses" /> : (
            <table className="table min-w-[520px]">
              <thead><tr><th>Name</th><th>Plan</th><th>Status</th><th className="text-right">Members</th><th className="text-right">Devices</th><th /></tr></thead>
              <tbody>
                {businesses.map((b: any) => (
                  <tr key={b.id}>
                    <td className="font-medium">
                      {b.name} {b.suspended && <Badge tone="red">{t('admin.suspended')}</Badge>}
                    </td>
                    <td>{b.subscription?.plan ?? '—'}</td>
                    <td><Badge tone={b.subscription ? 'blue' : 'gray'}>{b.subscription?.status ?? 'none'}</Badge></td>
                    <td className="text-right">{b.members}</td>
                    <td className="text-right">{b.devices}</td>
                    <td className="text-right">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void toggleSuspend(b)}>
                        {b.suspended ? t('admin.reactivate') : t('admin.suspend')}
                      </Button>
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
            <table className="table min-w-[520px]">
              <thead><tr><th>Reference</th><th>Business</th><th>Status</th><th className="text-right">Amount</th></tr></thead>
              <tbody>
                {payments.slice(0, 20).map((p: any) => (
                  <tr key={p.id}>
                    <td className="text-xs">{p.providerReference}</td>
                    <td>{p.business?.name}</td>
                    <td><Badge tone={p.status === 'PAID' ? 'green' : p.status === 'FAILED' ? 'red' : 'yellow'}>{p.status}</Badge></td>
                    <td className="text-right">{Number(p.amount).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">Emails</h2>
          {emails.length === 0 ? <EmptyState title="No emails" /> : (
            <table className="table min-w-[520px]">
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
            <table className="table">
              <thead><tr><th>Tool</th><th className="text-right">Calls</th><th className="text-right">Tokens in</th><th className="text-right">Tokens out</th></tr></thead>
              <tbody>
                {aiUsage.byTool.map((t: any) => (
                  <tr key={t.toolName}>
                    <td>{t.toolName}</td>
                    <td className="text-right">{t.count}</td>
                    <td className="text-right">{t.tokensIn}</td>
                    <td className="text-right">{t.tokensOut}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto xl:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Audit logs</h2>
          {auditLogs.length === 0 ? <EmptyState title="No audit logs" /> : (
            <table className="table">
              <thead><tr><th>When</th><th>Action</th><th>Entity</th><th>User</th></tr></thead>
              <tbody>
                {auditLogs.slice(0, 30).map((l: any) => (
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
      <ErrorText>{''}</ErrorText>
    </div>
  );
}
