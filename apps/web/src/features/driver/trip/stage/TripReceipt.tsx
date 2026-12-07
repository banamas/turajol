/**
 * Итог рейса — как квитанция в Kaspi: зелёная галочка, крупно нетто, под ним груз; ниже пунктиром —
 * «по накладной», расхождение и итог одной строкой («Вес совпал с накладной»), потом время на заводе,
 * выезд, рейс и номер. Сравнение с прежним ожиданием у ворот — одной мелкой строкой.
 * Тот же блок — на карте сразу после рейса и в «Итогах рейса» из истории.
 */
import type { VisitDTO } from '@tz/shared';
import { Check, CircleCheck, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn, PlateBadge } from '@/ui';
import { UnbrokenParam } from '../../components/UnbrokenParam';
import { tidy } from '../../lib/typography';
import { timeAtPlantMs } from '../../model/tripStats';
import { receiptVerdict, weightReceipt, type ReceiptVerdictKind } from '../../model/weights';

const VERDICT: Readonly<Record<ReceiptVerdictKind, { className: string; icon: LucideIcon }>> = {
  match: { className: 'text-success-ink', icon: CircleCheck },
  off: { className: 'text-warning-ink', icon: TriangleAlert },
  check: { className: 'text-danger-ink', icon: ShieldAlert },
};

function Row({ label, children, strong = false }: { label: ReactNode; children: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={cn('d-num text-right text-ink', strong ? 'font-bold' : 'font-semibold')}>{children}</dd>
    </div>
  );
}

const Dashed = () => <hr aria-hidden="true" className="my-2 border-0 border-t border-dashed border-line-strong" />;

export function TripReceipt({ visit, showTitle = false }: { visit: VisitDTO; /** «Рейс завершён» под галочкой — когда его не сказала шапка. */ showTitle?: boolean }) {
  const t = useT();
  const f = useFormat();
  const { settings, materialName } = useBootstrap();
  const receipt = weightReceipt(visit);
  const verdict = receipt ? receiptVerdict(receipt) : null;
  const atPlant = timeAtPlantMs(visit);
  const net = visit.weights.netKg;
  // Расхождение — «нетто минус накладная»: минус — привезли меньше, чем в накладной.
  const diffKg = receipt?.complete && receipt.diffKg !== null ? -receipt.diffKg : null;
  const Verdict = verdict ? VERDICT[verdict.kind] : null;

  return (
    <section aria-label={t('driver.trip.doneTitle')} className="flex flex-col items-center text-center">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-success text-white">
        <Check className="size-8" strokeWidth={3} />
      </span>
      {showTitle && <p className="mt-3 font-semibold text-ink-muted">{t('driver.trip.doneTitle')}</p>}
      {net !== null && <p className="d-num mt-2 text-[2.25rem] font-bold leading-[2.75rem] tracking-[-0.02em] text-ink">{f.kg(net)}</p>}
      <p className="text-ink-muted">{t('driver.trip.receipt.netOf', { material: materialName(visit.materialId) })}</p>

      <dl className="mt-4 w-full rounded-xl bg-surface-2 px-4 py-3 text-left">
        {receipt?.declaredKg != null && <Row label={t('driver.receipt.declared')}>{f.kg(receipt.declaredKg)}</Row>}
        {diffKg !== null && (
          <Row label={t('driver.receipt.diff')}>
            {/* Типографский минус «−», а не дефис: в столбце цифр дефис теряется. */}
            {f.kgSigned(diffKg).replace('-', '−')}
          </Row>
        )}
        {verdict && Verdict && (
          <p className={cn('flex items-center gap-2 py-1.5 font-semibold', Verdict.className)}>
            <Verdict.icon aria-hidden="true" className="size-5 shrink-0" />
            {t(`driver.receipt.verdict.${verdict.kind}`)}
          </p>
        )}
        {(receipt?.declaredKg != null || verdict) && <Dashed />}
        {atPlant !== null && <Row label={t('driver.trip.atPlant')}>{f.duration(atPlant)}</Row>}
        {visit.times.gateOutAt !== null && <Row label={t('driver.trip.exitAt')}>{f.time(visit.times.gateOutAt)}</Row>}
        {/* На «Итогах рейса» рейс и номер — в подробностях ниже; в шторке над картой — здесь. */}
        {!showTitle && (
          <Row label={t('driver.facts.trip', { number: visit.number })}>
            <PlateBadge plate={visit.plate} size="sm" className="align-middle" />
          </Row>
        )}
      </dl>
      {atPlant !== null && (
        <p className="d-caption mt-3 text-ink-muted">
          <UnbrokenParam render={(baseline) => tidy(t('driver.trip.baseline', { baseline }))} value={f.minutes(settings.baselineGateWaitMin)} />
        </p>
      )}
    </section>
  );
}
