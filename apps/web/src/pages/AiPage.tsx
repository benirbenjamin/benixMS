import { Card, PageHeader } from '../components/ui';
import { AiAssistant } from '../components/AiAssistant';
import { useI18n } from '../lib/i18n';

export function AiPage() {
  const { t } = useI18n();
  return (
    <div>
      <PageHeader title={t('ai.title')} subtitle={t('ai.ask_anything')} />
      <Card className="p-0">
        <AiAssistant fullPage />
      </Card>
    </div>
  );
}
