/**
 * Итог выбранного взвешивания из журнала: вердикт (цвет + иконка + слово), цифры и вывод простыми словами,
 * печать талона. Открывается по строке «Последние взвешивания» — текущую машину показывает ScaleHero.
 */
import type { VisitDTO } from '@tz/shared';
import { Printer, X } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Button, CardHeader, cn, IconButton, StatusPill, TONE_BORDER } from '@/ui';
import { WeightNumbers } from './ScaleHero';
import { useResultText } from './useResultText';
import { VERDICT_META } from './weighing';

export interface WeighingResultProps {
  visit: VisitDTO;
  onPrint: (visit: VisitDTO) => void;
  onClose: () => void;
}

export function WeighingResult({ visit, onPrint, onClose }: WeighingResultProps) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const text = useResultText()(visit);
  const verdict = visit.weights.verdict ?? 'none';
  const meta = VERDICT_META[verdict];
  if (visit.weights.secondKg === null) return null;

  return (
    <section
      aria-labelledby="scale-result-title"
      className={cn(
        'rounded-2xl border-2 bg-surface p-4 text-ink shadow-card sm:p-5',
        TONE_BORDER[meta.tone],
      )}
    >
      <CardHeader
        title={
          <span id="scale-result-title">{t('scale.result.title', { plate: f.plate(visit.plate) })}</span>
        }
        subtitle={[
          materialName(visit.materialId),
          visit.supplierName,
          visit.times.weigh2At !== null ? f.time(visit.times.weigh2At) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<Printer aria-hidden="true" />}
              onClick={() => onPrint(visit)}
            >
              {t('scale.result.print')}
            </Button>
            <IconButton icon={<X aria-hidden="true" />} label={t('scale.result.close')} onClick={onClose} />
          </>
        }
      />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill
            tone={meta.tone}
            icon={meta.icon}
            label={t(`scale.verdict.${verdict}`)}
            size="lg"
            variant="solid"
          />
          {text?.comparison && <p className="text-lg text-ink">{text.comparison}</p>}
        </div>
        {(text?.cost || verdict === 'critical') && (
          <p className="font-semibold text-danger-ink">
            {[text?.cost, verdict === 'critical' ? t('scale.phase.holdHint') : null]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        <WeightNumbers visit={visit} />
      </div>
    </section>
  );
}
