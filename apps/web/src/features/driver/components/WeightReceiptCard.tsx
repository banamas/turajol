/**
 * Чек взвешивания — как настоящая квитанция: брутто, тара, нетто, по накладной, расхождение (в кг),
 * под чертой — итог одной строкой («Вес совпал с накладной»). Весы и время — мелко под заголовком.
 * Водителю платят за рейс или за тонну, поэтому чек — его доказательство в споре о деньгах.
 * «Не согласен с весом» — контрольное перевзвешивание по регламенту, кнопка вторичная.
 */
import type { VisitDTO } from '@tz/shared';
import { CircleCheck, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { receiptVerdict, weightReceipt, type ReceiptVerdict, type ReceiptVerdictKind } from '../model/weights';
import { useMoment } from '../hooks/useMoment';
import { DButton, FactList, FactRow, Panel, PanelHeading } from '../ui';
import { DisputeSheet } from './DisputeSheet';

const VERDICT_META: Readonly<Record<ReceiptVerdictKind, { className: string; icon: LucideIcon }>> = {
  match: { className: 'text-success-ink', icon: CircleCheck },
  off: { className: 'text-warning-ink', icon: TriangleAlert },
  check: { className: 'text-danger-ink', icon: ShieldAlert },
};

/** Итог под чертой: цвет + иконка + слово. */
function VerdictLine({ verdict }: { verdict: ReceiptVerdict }) {
  const t = useT();
  const { className, icon: Icon } = VERDICT_META[verdict.kind];
  return (
    <p className={cn('flex items-start gap-2 border-t border-dashed border-line-strong pt-3 font-semibold', className)}>
      <Icon aria-hidden="true" className="size-6 shrink-0" />
      {t(`driver.receipt.verdict.${verdict.kind}`)}
    </p>
  );
}

export interface WeightReceiptCardProps {
  visit: VisitDTO;
  /** inset — серый блок на шторке (она сама белый лист); panel — карточка на сером фоне экрана. */
  variant?: 'panel' | 'inset';
  /**
   * Только брутто и тара (и где взвесили): нетто, накладная и итог уже сказаны крупно в квитанции
   * над этим чеком («Итоги рейса») — без повторов.
   */
  compact?: boolean;
}

export function WeightReceiptCard({ visit, variant = 'panel', compact = false }: WeightReceiptCardProps) {
  const t = useT();
  const f = useFormat();
  const { scaleName } = useBootstrap();
  const { moment } = useMoment();
  const [disputeOpen, setDisputeOpen] = useState(false);
  const receipt = weightReceipt(visit);
  if (receipt === null) return null;

  const verdict = receiptVerdict(receipt);
  // Контрольное взвешивание — после второго взвешивания и до выезда (так же проверяет сервер).
  const canDispute =
    receipt.complete &&
    visit.reweighRequestedAt === null &&
    (visit.status === 'weigh_out' || visit.status === 'hold');
  const when = receipt.weighedAt === null ? null : moment(receipt.weighedAt);
  const meta = receipt.scaleId !== null && when !== null ? t('driver.receipt.weighedOn', { scale: scaleName(receipt.scaleId), time: when }) : undefined;
  // Расхождение — «нетто минус накладная»: минус — привезли меньше, чем в накладной.
  const diffKg = receipt.diffKg === null ? null : -receipt.diffKg;

  return (
    <Panel
      as="section"
      aria-label={t('driver.receipt.title')}
      className={cn('print-avoid-break flex flex-col gap-3', variant === 'inset' && 'border-0 bg-surface-2 shadow-none')}
    >
      <PanelHeading title={t('driver.receipt.title')} meta={meta} spaced={false} />
      <FactList>
        {receipt.grossKg !== null && <FactRow label={t('driver.receipt.gross')}>{f.kg(receipt.grossKg)}</FactRow>}
        {receipt.tareKg !== null && <FactRow label={t('driver.receipt.tare')}>{f.kg(receipt.tareKg)}</FactRow>}
        {!compact && receipt.netKg !== null && (
          <FactRow label={t('driver.receipt.net')} strong>
            {f.kg(receipt.netKg)}
          </FactRow>
        )}
        {!compact && receipt.declaredKg !== null && (
          <FactRow label={t('driver.receipt.declared')}>{f.kg(receipt.declaredKg)}</FactRow>
        )}
        {!compact && receipt.complete && diffKg !== null && (
          <FactRow
            label={t('driver.receipt.diff')}
            hint={
              receipt.toleranceKg === null
                ? undefined
                : t('driver.receipt.tolerance', { tolerance: f.kg(receipt.toleranceKg) })
            }
          >
            {/* Типографский минус «−», а не дефис: в столбце цифр дефис теряется. */}
            {f.kgSigned(diffKg).replace('-', '−')}
          </FactRow>
        )}
      </FactList>
      {!compact && verdict && <VerdictLine verdict={verdict} />}
      {visit.reweighRequestedAt !== null && visit.status !== 'hold' && (
        <p className="flex items-center gap-2 font-medium text-ink-muted">
          <ShieldAlert aria-hidden="true" className="size-5 shrink-0" />
          {t('driver.receipt.disputed')}
        </p>
      )}
      {canDispute && (
        <DButton variant="secondary" size="regular" block className="no-print" onClick={() => setDisputeOpen(true)}>
          {t('driver.receipt.dispute')}
        </DButton>
      )}
      <DisputeSheet visit={visit} open={disputeOpen} onClose={() => setDisputeOpen(false)} />
    </Panel>
  );
}
