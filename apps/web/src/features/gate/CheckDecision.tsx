/**
 * «Проверить» (PRODUCT.md G-02, G-03): камера не уверена в номере или машины нет в записи.
 * Охранник видит, что прочитала камера, сверяет с похожими записанными номерами (отличия подсвечены)
 * и решает одним касанием: «Пропустить» / «Отказать» / «Оформить без записи».
 */
import { formatPlate, type PlateReadDTO, type VisitDTO } from '@tz/shared';
import { CircleCheck, OctagonX, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, cn, IconButton, PlateBadge } from '@/ui';
import { AnswerFrame } from './AnswerFrame';
import { closestPlates, diffPlates } from './plateDiff';
import { ANSWER_META, checkTone, isBooked, readReasonText } from './readMeta';
import type { GateActions } from './useGate';

/** Насколько непохожие номера ещё предлагать охраннику на выбор. */
const CANDIDATE_MAX_DISTANCE = 2;
const CANDIDATE_LIMIT = 4;

function PlateWithDiff({ read, expected }: { read: string; expected: string }) {
  return (
    <span className="inline-flex whitespace-pre rounded-md border-2 border-black bg-white px-2 py-1 font-mono text-2xl font-bold tracking-wide text-black">
      {diffPlates(read, expected).map((c, i) => (
        <span key={i} className={cn(c.differs && 'rounded bg-amber px-0.5')}>
          {c.char}
        </span>
      ))}
    </span>
  );
}

function CandidateOption({
  visit,
  read,
  selected,
  onSelect,
}: {
  visit: VisitDTO;
  read: PlateReadDTO;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-2 p-3 text-left transition-colors',
        selected ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong',
      )}
    >
      <PlateWithDiff read={read.plate} expected={visit.plate} />
      {!isBooked(visit) && <Badge>{t('gate.expected.walkIn')}</Badge>}
      <span className="min-w-0 text-sm text-ink-muted">
        {[
          visit.driverName,
          materialName(visit.materialId),
          visit.supplierName,
          visit.slotStart !== null && visit.slotEnd !== null
            ? t('gate.answer.window', { window: f.window(visit.slotStart, visit.slotEnd) })
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </button>
  );
}

export interface CheckDecisionProps {
  read: PlateReadDTO;
  snapshot: string | null;
  expected: readonly VisitDTO[];
  visitsById: ReadonlyMap<string, VisitDTO>;
  actions: GateActions;
  onResolved: (readId: string) => void;
  onWalkIn: (read: PlateReadDTO) => void;
}

function initialSelection(read: PlateReadDTO, expected: readonly VisitDTO[]): string | null {
  if (read.matchedVisitId) return read.matchedVisitId;
  const [best] = closestPlates(read.plate, expected, (v) => v.plate, { maxDistance: 1, limit: 1 });
  return best?.item.id ?? null;
}

export function CheckDecision({
  read,
  snapshot,
  expected,
  visitsById,
  actions,
  onResolved,
  onWalkIn,
}: CheckDecisionProps) {
  const t = useT();
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection(read, expected));

  const matched = read.matchedVisitId ? visitsById.get(read.matchedVisitId) : undefined;
  const candidates = closestPlates(read.plate, expected, (v) => v.plate, {
    maxDistance: CANDIDATE_MAX_DISTANCE,
    limit: CANDIDATE_LIMIT,
  }).map((match) => match.item);
  const options =
    matched && !candidates.some((v) => v.id === matched.id) ? [matched, ...candidates] : candidates;
  const busy = actions.confirm.isPending;

  const decide = (action: 'open' | 'deny') => {
    actions.confirm.mutate(
      { readId: read.id, visitId: selectedId, action },
      {
        onSuccess: () => {
          const plate = formatPlate(read.plate);
          if (action === 'open') toast.success(t('gate.operator.allowed', { plate }));
          else toast.info(t('gate.operator.denied', { plate }));
          onResolved(read.id);
        },
      },
    );
  };

  return (
    <AnswerFrame
      animationKey={read.id}
      tone={checkTone(read)}
      icon={ANSWER_META.check.icon}
      word={t('gate.answer.check')}
      reason={readReasonText(t, read)}
      aside={
        <IconButton
          icon={<X aria-hidden="true" />}
          label={t('gate.operator.dismiss')}
          onClick={() => onResolved(read.id)}
        />
      }
    >
      <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
            {t('gate.operator.read')}
          </span>
          <PlateBadge plate={read.plate} size="xl" />
          {snapshot && (
            <img
              src={snapshot}
              alt={t('gate.operator.snapshot')}
              className="h-16 w-auto self-start rounded-md ring-1 ring-line"
            />
          )}
        </div>
        <div
          role="radiogroup"
          aria-label={t('gate.operator.pickVisit')}
          className="flex min-w-0 flex-col gap-2"
        >
          <span className="text-sm font-semibold text-ink">{t('gate.operator.pickVisit')}</span>
          {options.length === 0 ? (
            <p className="rounded-xl bg-surface-2 p-3 text-sm text-ink-muted">
              {t('gate.operator.noCandidates')}
            </p>
          ) : (
            options.map((visit) => (
              <CandidateOption
                key={visit.id}
                visit={visit}
                read={read}
                selected={visit.id === selectedId}
                onSelect={() => setSelectedId(visit.id)}
              />
            ))
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Button
          variant="success"
          size="xl"
          icon={<CircleCheck aria-hidden="true" />}
          disabled={!selectedId}
          loading={busy && actions.confirm.variables?.action === 'open'}
          onClick={() => decide('open')}
        >
          {t('gate.operator.allow')}
        </Button>
        <Button
          variant="danger"
          size="xl"
          icon={<OctagonX aria-hidden="true" />}
          disabled={busy}
          loading={busy && actions.confirm.variables?.action === 'deny'}
          onClick={() => decide('deny')}
        >
          {t('gate.operator.deny')}
        </Button>
        <Button
          variant="secondary"
          size="xl"
          icon={<UserPlus aria-hidden="true" />}
          onClick={() => onWalkIn(read)}
        >
          {t('gate.operator.walkIn')}
        </Button>
      </div>
      {!selectedId && <p className="text-sm text-ink-muted">{t('gate.operator.allowHint')}</p>}
    </AnswerFrame>
  );
}
