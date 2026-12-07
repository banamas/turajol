/**
 * «Сбросить день»: демо-мир возвращается к 07:40, ×10, записи живых участников стираются.
 * Действие необратимое — только через окно подтверждения с описанием последствий.
 */
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { Button, Card, Modal } from '@/ui';
import type { DemoActions } from './useDemoActions';

export function ResetCard({ actions }: { actions: DemoActions }) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const reset = () =>
    actions.reset.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        toast.success(t('demo.reset.done'));
      },
    });

  return (
    <Card as="section" aria-labelledby="demo-reset-title" className="flex flex-col gap-3">
      <h2 id="demo-reset-title" className="text-base font-bold">
        {t('demo.reset.title')}
      </h2>
      <p className="text-sm text-ink-muted">{t('demo.reset.hint')}</p>
      <Button
        variant="danger"
        size="lg"
        icon={<RotateCcw aria-hidden="true" />}
        onClick={() => setConfirming(true)}
      >
        {t('demo.reset.button')}
      </Button>
      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('demo.reset.confirmTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              variant="danger"
              icon={<RotateCcw aria-hidden="true" />}
              loading={actions.reset.isPending}
              onClick={reset}
            >
              {t('demo.reset.confirm')}
            </Button>
          </>
        }
      >
        <p className="flex gap-3 rounded-xl bg-warning-soft p-3 text-warning-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          {t('demo.reset.warning')}
        </p>
      </Modal>
    </Card>
  );
}
