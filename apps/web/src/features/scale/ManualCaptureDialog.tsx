/**
 * Ручная фиксация веса (PRODUCT.md W-01, W-05): только если автоматика не справилась.
 * Каждое такое взвешивание отмечается в журнале и вызывает тревогу у диспетчера — об этом
 * весовщик видит предупреждение до того, как нажмёт кнопку.
 * Пока машина стоит не целиком (перекрыт ИК-луч), записать нельзя ни показание, ни введённое
 * число: часть веса на земле, а «ось мимо весов» — известная схема занизить тару или поднять брутто.
 * Луч перекрыт дольше 2 минут — вероятно, неисправен датчик: разрешено только введённое число
 * (правила — manualCapture.ts).
 */
import { formatPlate, type CaptureBlockReason } from '@tz/shared';
import { ArrowLeftRight, OctagonAlert, PenLine, Scale, TriangleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';
import { Button, Modal, TextField } from '@/ui';
import { BEAM_STUCK_MS, manualCaptureRules, type ManualCaptureNote } from './manualCapture';
import type { ScaleActions } from './useScale';
import { MANUAL_KG_MAX, MANUAL_KG_MIN, manualCaptureKg } from './weighing';

/** Какой кнопкой записан вес: показание табло или введённое число (для индикатора загрузки). */
type CaptureSource = 'live' | 'typed';

/** Предупреждение над кнопками: ручная запись = тревога; колесо на краю; луч завис. */
function CaptureNote({ note }: { note: ManualCaptureNote }) {
  const t = useT();
  if (note === 'warning') {
    return (
      <p role="note" className="flex gap-3 rounded-xl bg-warning-soft p-3 text-sm text-warning-ink">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {t('scale.manual.warning')}
      </p>
    );
  }
  const Icon = note === 'beamStuck' ? OctagonAlert : ArrowLeftRight;
  return (
    <p
      role="alert"
      className="flex gap-3 rounded-xl bg-danger-soft p-3 text-sm font-semibold text-danger-ink"
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      {note === 'beamStuck'
        ? t('scale.manual.beamStuck', { minutes: BEAM_STUCK_MS / 60_000 })
        : t('scale.manual.edgeBlocked')}
    </p>
  );
}

export interface ManualCaptureDialogProps {
  open: boolean;
  onClose: () => void;
  visitId: string;
  plate: string;
  liveKg: number | null;
  /** Почему терминал сейчас не даёт записать вес (ScaleStateDTO.captureBlock). */
  block: CaptureBlockReason | null;
  /** Луч перекрыт под машиной дольше 2 минут — разрешено ввести вес числом (usePlatformEdge). */
  beamStuck: boolean;
  actions: ScaleActions;
}

export function ManualCaptureDialog({
  open,
  onClose,
  visitId,
  plate,
  liveKg,
  block,
  beamStuck,
  actions,
}: ManualCaptureDialogProps) {
  const t = useT();
  const f = useFormat();
  const [typed, setTyped] = useState('');
  const [source, setSource] = useState<CaptureSource | null>(null);
  const typedKg =
    typed.trim() === '' ? null : manualCaptureKg(Number(typed.replace(/\s/g, '').replace(',', '.')));
  // Показание табло уходит на сервер как ручной вес: иначе сервер ждёт стабилизации, а её и нет.
  const liveCaptureKg = manualCaptureKg(liveKg);
  const busy = actions.capture.isPending;
  const rules = manualCaptureRules(block, beamStuck);

  const capture = (manualKg: number, from: CaptureSource) => {
    setSource(from);
    actions.capture.mutate(
      { visitId, manualKg },
      {
        onSuccess: () => {
          toast.warning(t('scale.manual.done', { plate: formatPlate(plate) }), {
            description: t('scale.manual.flagged'),
          });
          setTyped('');
          onClose();
        },
      },
    );
  };

  const submitTyped = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (typedKg !== null) capture(typedKg, 'typed');
  };

  const range = { min: f.kg(MANUAL_KG_MIN), max: f.kg(MANUAL_KG_MAX) };
  const liveHint =
    liveKg !== null && liveCaptureKg === null
      ? t('scale.manual.liveOutOfRange', range)
      : t('scale.manual.captureLiveHint');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('scale.manual.title', { plate: formatPlate(plate) })}
      size="md"
    >
      <div className="flex flex-col gap-5">
        <CaptureNote note={rules.note} />

        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            block
            icon={<Scale aria-hidden="true" />}
            disabled={liveCaptureKg === null || busy || !rules.live}
            loading={busy && source === 'live'}
            onClick={() => {
              if (liveCaptureKg !== null) capture(liveCaptureKg, 'live');
            }}
          >
            {liveKg === null
              ? t('scale.manual.noReading')
              : t('scale.manual.captureLive', { kg: f.kg(liveCaptureKg ?? liveKg) })}
          </Button>
          {/* Пока луч перекрыт, кнопка выключена, а почему — сказано выше: «будет записано то, что на табло» лишнее. */}
          {rules.live && <p className="text-xs text-ink-subtle">{liveHint}</p>}
        </div>

        <form onSubmit={submitTyped} className="flex flex-col gap-2 border-t border-line pt-4">
          <TextField
            label={t('scale.manual.typedLabel')}
            hint={t('scale.manual.typedHint', range)}
            inputMode="numeric"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            size="lg"
            className="font-mono"
          />
          <Button
            type="submit"
            variant="danger"
            icon={<PenLine aria-hidden="true" />}
            disabled={typedKg === null || busy || !rules.typed}
            loading={busy && source === 'typed'}
          >
            {typedKg !== null
              ? t('scale.manual.captureTyped', { kg: f.kg(typedKg) })
              : t('scale.manual.captureTypedEmpty')}
          </Button>
        </form>
      </div>
    </Modal>
  );
}
