import { CloudUpload } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { Spinner } from '@/ui';
import { useOutbox } from '../storage/outbox';

/** «Ждёт отправки: 1 действие» — водитель видит, что его нажатие не потерялось. */
export function OutboxIndicator() {
  const t = useT();
  const pending = useOutbox().length;
  if (pending === 0) return null;
  return (
    <div role="status" className="d-caption flex items-center gap-2 border-t border-line bg-primary-soft px-4 py-2 text-primary-ink">
      <CloudUpload aria-hidden="true" className="size-5 shrink-0" />
      <span className="flex-1 font-semibold">{t('driver.outbox.pending', { count: pending })}</span>
      <Spinner size="sm" />
    </div>
  );
}
