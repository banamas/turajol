/**
 * Данные панели не загрузились: говорим об этом прямо и даём «Повторить».
 * Пустой список вместо ошибки обманывает диспетчера: «SMS нет», «свободных окон нет», хотя их просто не получили.
 */
import { RefreshCw, ServerCrash } from 'lucide-react';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { Button, EmptyState } from '@/ui';

export interface LoadErrorProps {
  title: string;
  error: unknown;
  /** Повторный запрос уже идёт. */
  retrying: boolean;
  onRetry: () => void;
}

export function LoadError({ title, error, retrying, onRetry }: LoadErrorProps) {
  const t = useT();
  const describeError = useErrorMessage();
  return (
    <EmptyState
      icon={ServerCrash}
      title={title}
      description={describeError(error)}
      action={
        <Button size="sm" variant="secondary" icon={<RefreshCw aria-hidden="true" />} loading={retrying} onClick={onRetry}>
          {t('common.actions.retry')}
        </Button>
      }
    />
  );
}
