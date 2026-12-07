/**
 * Режим «Веб-камера» поста КПП: живое видео с рамкой-подсказкой под табличку 520×112 мм,
 * ход распознавания (ч/б кадр, голосование 3 из 5) и чтение QR-пропуска.
 * Жюри подносит напечатанный номер к камере ноутбука — шлагбаум открывается сам.
 */
import { formatPlate } from '@tz/shared';
import { Camera, CircleCheck, QrCode, RotateCcw, ScanLine } from 'lucide-react';
import { useId, useRef } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, cn, Spinner, StatusPill } from '@/ui';
import { PLATE_ASPECT, PLATE_FLAG_SHARE } from '../plateGeometry';
import { GUIDE_WIDTH_SHARE } from './frameCapture';
import { DEFAULT_VOTER_OPTIONS, type VoteOutcome } from './plateVoter';
import { useCameraStream, type CameraStream } from './useCameraStream';
import { useWebcamReader, type AcceptedPlate, type OcrStatus } from './useWebcamReader';

export interface WebcamViewProps {
  onPlate: (plate: AcceptedPlate) => void;
  onPass: (passCode: string) => void;
}

function GuideFrame({ outcome }: { outcome: VoteOutcome }) {
  const t = useT();
  const locked = outcome.kind === 'accepted' || outcome.kind === 'held';
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-lg border-4 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)] transition-colors',
        locked ? 'border-success' : 'border-amber',
      )}
      style={{
        left: `${((1 - GUIDE_WIDTH_SHARE) / 2) * 100}%`,
        width: `${GUIDE_WIDTH_SHARE * 100}%`,
        aspectRatio: PLATE_ASPECT,
      }}
    >
      <span
        className="absolute inset-y-0 left-0 border-r-2 border-dashed border-white/60 bg-white/10"
        style={{ width: `${PLATE_FLAG_SHARE * 100}%` }}
      />
      <span
        className={cn(
          'absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold',
          locked ? 'bg-success text-white' : 'bg-amber text-navy',
        )}
      >
        {locked ? formatPlate(outcome.plate) : t('gate.webcam.guide')}
      </span>
    </div>
  );
}

function OcrBadge({ status }: { status: OcrStatus }) {
  const t = useT();
  const f = useFormat();
  if (status.kind === 'ready')
    return <StatusPill tone="success" icon={ScanLine} label={t('gate.webcam.ocrReady')} size="sm" live />;
  if (status.kind === 'error')
    return <StatusPill tone="danger" icon={ScanLine} label={t('gate.webcam.ocrFailed')} size="sm" />;
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-surface/90 px-2.5 py-1 text-xs font-semibold text-ink">
      <Spinner size="sm" />
      {t('gate.webcam.loadingOcr', { percent: f.percent(status.progress * 100) })}
    </span>
  );
}

function VoteDots({ votes, outcome }: { votes: ReadonlyArray<string | null>; outcome: VoteOutcome }) {
  const t = useT();
  const leader = outcome.kind === 'none' ? null : outcome.plate;
  const slots = Array.from({ length: DEFAULT_VOTER_OPTIONS.windowSize }, (_, i) => votes[i] ?? null);
  const agreeing = leader ? votes.filter((plate) => plate === leader).length : 0;
  return (
    <div className="flex items-center gap-2" title={t('gate.webcam.votesHint')}>
      <span className="flex gap-1" aria-hidden="true">
        {slots.map((plate, i) => (
          <span
            key={i}
            className={cn(
              'size-3 rounded-full',
              plate === null ? 'bg-surface-3' : plate === leader ? 'bg-success' : 'bg-warning',
            )}
          />
        ))}
      </span>
      <span className="text-sm text-ink-muted">
        {t('gate.webcam.votes', {
          votes: agreeing,
          required: DEFAULT_VOTER_OPTIONS.required,
          total: DEFAULT_VOTER_OPTIONS.windowSize,
        })}
      </span>
    </div>
  );
}

function CameraProblem({ camera }: { camera: CameraStream }) {
  const t = useT();
  if (camera.state.status !== 'error') return null;
  return (
    <div
      role="alert"
      className="flex aspect-video flex-col items-center justify-center gap-4 rounded-xl bg-navy p-6 text-center text-white"
    >
      <Camera aria-hidden="true" className="size-10 text-amber" />
      <p className="max-w-md text-lg font-semibold">{t(`gate.webcam.errors.${camera.state.reason}`)}</p>
      {camera.state.reason !== 'insecure' && camera.state.reason !== 'unsupported' && (
        <Button variant="accent" icon={<RotateCcw aria-hidden="true" />} onClick={camera.restart}>
          {t('common.actions.retry')}
        </Button>
      )}
    </div>
  );
}

function DevicePicker({ camera }: { camera: CameraStream }) {
  const t = useT();
  const id = useId();
  if (camera.devices.length < 2) return null;
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-ink-muted">
      {t('gate.webcam.device')}
      <select
        id={id}
        value={camera.deviceId ?? ''}
        onChange={(event) => camera.selectDevice(event.target.value || null)}
        className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
      >
        <option value="">{t('gate.webcam.defaultDevice')}</option>
        {camera.devices.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function WebcamView({ onPlate, onPass }: WebcamViewProps) {
  const t = useT();
  const camera = useCameraStream();
  const previewRef = useRef<HTMLCanvasElement>(null);
  const live = camera.state.status === 'live';
  const reader = useWebcamReader({ enabled: live, getVideo: camera.getVideo, previewRef, onPlate, onPass });

  return (
    <div className="flex flex-col gap-3">
      {camera.state.status === 'error' ? (
        <CameraProblem camera={camera} />
      ) : (
        // Рамка-подсказка позиционируется в процентах от видео, поэтому обёртка облегает видео точно;
        // высота ограничена, чтобы итог чтения был виден без прокрутки на проекторе 1080p.
        <div
          className={cn(
            'relative mx-auto overflow-hidden rounded-xl bg-black',
            live ? 'w-fit max-w-full' : 'aspect-video w-full',
          )}
        >
          <video
            ref={camera.videoRef}
            muted
            playsInline
            autoPlay
            className={cn('block h-auto max-h-[46vh] w-auto max-w-full', !live && 'hidden')}
          />
          {live ? (
            <GuideFrame outcome={reader.outcome} />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-white">
              <Spinner size="lg" label={t('gate.webcam.starting')} />
            </div>
          )}
          <div className="absolute left-3 top-3">
            <OcrBadge status={reader.ocr} />
          </div>
          {reader.outcome.kind === 'held' && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
              <Badge tone="success" variant="solid" icon={<CircleCheck aria-hidden="true" />}>
                {t('gate.webcam.held', { plate: formatPlate(reader.outcome.plate) })}
              </Badge>
            </div>
          )}
        </div>
      )}

      <p className="flex items-center gap-2 font-semibold text-ink">
        <QrCode aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
        {t('gate.webcam.hint')}
      </p>

      {live && reader.ocr.kind === 'error' && (
        <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-ink">
          {t('gate.webcam.ocrError')}
        </p>
      )}

      <div className="grid gap-3 rounded-xl bg-surface-2 p-3 md:grid-cols-[minmax(0,14rem)_1fr]">
        <figure className="flex flex-col gap-1">
          <canvas ref={previewRef} className="h-auto w-full rounded-md bg-white ring-1 ring-line" />
          <figcaption className="text-xs text-ink-subtle">{t('gate.webcam.preview')}</figcaption>
        </figure>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-sm text-ink-muted">
            {t('gate.webcam.lastText')}:{' '}
            <code className="font-mono font-bold text-ink">{reader.lastText || '—'}</code>
            {reader.lastCandidate && (
              <span className="ml-2 font-mono text-success-ink">→ {formatPlate(reader.lastCandidate)}</span>
            )}
          </p>
          <VoteDots votes={reader.votes} outcome={reader.outcome} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {reader.frameMs !== null && (
              <span className="text-xs text-ink-subtle">
                {t('gate.webcam.frameMs', { ms: reader.frameMs })}
              </span>
            )}
            <DevicePicker camera={camera} />
          </div>
        </div>
      </div>
    </div>
  );
}
