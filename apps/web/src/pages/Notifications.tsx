import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

export function Notifications() {
  const { businessId } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: list = [], isLoading } = useQuery({
    queryKey: ['notifications', businessId],
    queryFn: () => api.listNotifications(businessId!),
    enabled: Boolean(businessId),
  });

  const readMut = useMutation({
    mutationFn: async () => {
      const unread = list.filter((n: any) => !n.readAt);
      await Promise.all(unread.map((n: any) => api.markNotificationRead(businessId!, n.id)));
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <div>
      <PageHeader
        title={t('notifications.title')}
        actions={
          <Button variant="secondary" onClick={() => readMut.mutate()} disabled={list.length === 0}>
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
          {list.map((n: any) => (
            <div key={n.id} className="flex items-start justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">{n.title}</p>
                <p className="text-sm text-slate-500">{n.message}</p>
                <p className="mt-1 text-xs text-slate-400">{formatDateTime(n.createdAt)}</p>
              </div>
              {!n.readAt && <Badge tone="blue">{n.type}</Badge>}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
