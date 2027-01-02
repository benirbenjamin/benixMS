import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

function actionPathFor(n: any): string | null {
  const data = n.data ?? {};
  if (data.actionPath) return String(data.actionPath);
  if (n.type === 'LOW_STOCK') return '/inventory';
  if (n.type === 'REVIEW_UNKNOWN_COST' || n.type === 'REVIEW_ESTIMATED_COST') return '/sales';
  if (n.type === 'SUBSCRIPTION_PAID') return '/subscription';
  return null;
}

export function Notifications() {
  const { businessId } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: list = [], isLoading } = useQuery({
    queryKey: ['notifications', businessId],
    queryFn: () => api.listNotifications(businessId!),
    enabled: Boolean(businessId),
  });

  const readAllMut = useMutation({
    mutationFn: () => api.markAllNotificationsRead(businessId!),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const readOneMut = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(businessId!, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const unread = (list as any[]).filter((n) => !n.readAt).length;

  function open(n: any) {
    if (!n.readAt) readOneMut.mutate(n.id);
    const path = actionPathFor(n);
    if (path) navigate(path);
  }

  return (
    <div>
      <PageHeader
        title={t('notifications.title')}
        subtitle={unread > 0 ? `${unread} ${t('notifications.unread_count')}` : t('notifications.all_caught_up')}
        actions={
          <Button
            variant="secondary"
            onClick={() => readAllMut.mutate()}
            disabled={list.length === 0 || unread === 0}
            loading={readAllMut.isPending}
          >
            {t('notifications.mark_read')}
          </Button>
        }
      />
      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
      ) : list.length === 0 ? (
        <EmptyState title={t('notifications.empty')} />
      ) : (
        <Card className="divide-y divide-slate-100 dark:divide-slate-800">
          {(list as any[]).map((n) => {
            const actionPath = actionPathFor(n);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => open(n)}
                className={`flex w-full items-start justify-between gap-3 py-3 text-left transition ${
                  n.readAt ? 'opacity-70' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />}
                  <div className="min-w-0">
                    <p className={`text-sm ${n.readAt ? 'font-normal' : 'font-semibold'}`}>{n.title}</p>
                    <p className="text-sm text-slate-500">{n.message}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {formatDateTime(n.createdAt)}
                      {actionPath ? ` · ${t('notifications.tap_review')}` : ''}
                    </p>
                  </div>
                </div>
                {!n.readAt && <Badge tone="blue">{t('notifications.new')}</Badge>}
              </button>
            );
          })}
        </Card>
      )}
    </div>
  );
}
