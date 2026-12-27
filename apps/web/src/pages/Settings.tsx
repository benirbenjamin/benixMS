import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CURRENCIES, ROLES } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, ErrorText, Field, Input, PageHeader, Select } from '../components/ui';

export function SettingsPage() {
  const { businessId, business, reload } = useAuth();
  const { t, lang, setLang } = useI18n();
  const qc = useQueryClient();
  const [profile, setProfile] = useState({ name: '', phone: '', email: '', address: '', currency: 'RWF', language: 'en', allowNegativeStock: false });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [invite, setInvite] = useState({ name: '', email: '', role: 'CASHIER' });
  const [branchName, setBranchName] = useState('');

  useEffect(() => {
    if (business) {
      setProfile({
        name: business.name ?? '',
        phone: business.phone ?? '',
        email: business.email ?? '',
        address: business.address ?? '',
        currency: business.currency ?? 'RWF',
        language: business.language ?? 'en',
        allowNegativeStock: Boolean(business.allowNegativeStock),
      });
    }
  }, [business]);

  const { data: members = [] } = useQuery({
    queryKey: ['members', businessId],
    queryFn: () => api.listMembers(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', businessId],
    queryFn: () => api.listBranches(businessId!),
    enabled: Boolean(businessId),
  });

  const { data: schedules = [] } = useQuery({
    queryKey: ['report-schedules', businessId],
    queryFn: () => api.reportSchedules(businessId!),
    enabled: Boolean(businessId),
  });
  const [scheduleKind, setScheduleKind] = useState('WEEKLY');
  const [scheduleRecipients, setScheduleRecipients] = useState('');
  const scheduleMut = useMutation({
    mutationFn: () =>
      api.createReportSchedule(businessId!, {
        kind: scheduleKind,
        recipients: scheduleRecipients.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    onSuccess: () => {
      setScheduleRecipients('');
      void qc.invalidateQueries({ queryKey: ['report-schedules'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });
  const removeScheduleMut = useMutation({
    mutationFn: (id: string) => api.deleteReportSchedule(businessId!, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['report-schedules'] }),
  });
  async function exportData() {
    try {
      const blob = await api.exportBusiness(businessId!);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `benixms-export-${businessId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  const saveMut = useMutation({
    mutationFn: () => api.updateBusiness(businessId!, profile),
    onSuccess: async () => {
      setError('');
      setMessage(t('settings.saved'));
      await reload();
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  const inviteMut = useMutation({
    mutationFn: () =>
      api.inviteMember(businessId!, { name: invite.name, email: invite.email, role: invite.role }),
    onSuccess: () => {
      setInvite({ name: '', email: '', role: 'CASHIER' });
      setMessage('Employee invited. They will receive an email to set their password.');
      void qc.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  const branchMut = useMutation({
    mutationFn: () => api.createBranch(businessId!, { name: branchName }),
    onSuccess: () => {
      setBranchName('');
      void qc.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader title={t('settings.title')} />
      {message && <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">{message}</p>}
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-semibold">{t('settings.business_profile')}</h2>
          <div className="space-y-3">
            <Field label={t('auth.business_name')}><Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('settings.phone')}><Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
              <Field label={t('settings.email')}><Input value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></Field>
            </div>
            <Field label={t('settings.address')}><Input value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('settings.currency')}>
                <Select value={profile.currency} onChange={(e) => setProfile({ ...profile, currency: e.target.value })}>
                  {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </Select>
              </Field>
              <Field label={t('settings.language')}>
                <Select value={profile.language} onChange={(e) => { setProfile({ ...profile, language: e.target.value }); setLang(e.target.value as never); }}>
                  <option value="en">English</option>
                  <option value="rw">Ikinyarwanda</option>
                  <option value="fr">Français</option>
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profile.allowNegativeStock} onChange={(e) => setProfile({ ...profile, allowNegativeStock: e.target.checked })} />
              {t('settings.allow_negative_stock')}
            </label>
            <div className="flex flex-wrap gap-2">
              <Button loading={saveMut.isPending} onClick={() => saveMut.mutate()}>{t('common.save')}</Button>
              <Button variant="secondary" onClick={() => void exportData()}>{t('settings.export_data')}</Button>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="mb-3 text-sm font-semibold">{t('nav.employees')}</h2>
            <table className="table mb-3">
              <thead><tr><th>{t('common.name')}</th><th>{t('common.email')}</th><th>Role</th></tr></thead>
              <tbody>
                {members.map((m: any) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="text-xs">{m.email}</td>
                    <td><Badge tone="blue">{m.role}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder={t('common.name')} value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
              <Input placeholder={t('common.email')} value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
              <Select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
                {ROLES.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
              </Select>
            </div>
            <Button variant="secondary" className="mt-2" loading={inviteMut.isPending} onClick={() => inviteMut.mutate()} disabled={!invite.name || !invite.email}>
              Invite employee
            </Button>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold">{t('nav.branches')}</h2>
            <div className="mb-2 flex flex-wrap gap-2">
              {branches.map((b: any) => (
                <Badge key={b.id} tone="gray">{b.name}</Badge>
              ))}
            </div>
            <div className="flex gap-2">
              <Input placeholder="Branch name" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
              <Button variant="secondary" loading={branchMut.isPending} onClick={() => branchMut.mutate()} disabled={!branchName}>{t('common.add')}</Button>
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold">{t('settings.automated_reports')}</h2>
            {schedules.length > 0 && (
              <table className="table mb-3">
                <thead>
                  <tr><th>Kind</th><th>{t('settings.recipients')}</th><th /></tr>
                </thead>
                <tbody>
                  {schedules.map((s: any) => (
                    <tr key={s.id}>
                      <td>{s.kind}</td>
                      <td className="text-xs">{(s.recipients ?? []).join(', ')}</td>
                      <td className="text-right">
                        <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => removeScheduleMut.mutate(s.id)}>
                          {t('common.delete')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="flex flex-wrap gap-2">
              <Select value={scheduleKind} onChange={(e) => setScheduleKind(e.target.value)} className="w-auto">
                <option value="DAILY">DAILY</option>
                <option value="WEEKLY">WEEKLY</option>
                <option value="MONTHLY">MONTHLY</option>
              </Select>
              <Input
                placeholder={t('settings.recipients')}
                value={scheduleRecipients}
                onChange={(e) => setScheduleRecipients(e.target.value)}
                className="min-w-[200px] flex-1"
              />
              <Button variant="secondary" loading={scheduleMut.isPending} onClick={() => scheduleMut.mutate()} disabled={!scheduleRecipients.trim()}>
                {t('common.add')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
