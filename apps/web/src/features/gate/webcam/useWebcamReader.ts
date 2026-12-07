/**
 * Чтение госномера и QR-пропуска с веб-камеры КПП.
 *
 * Каждые ~300 мс: сначала ищем QR (дёшево), затем вырезаем номер по рамке, готовим кадр и отдаём OCR.
 * Номер принимается голосованием «3 из 5 кадров» (plateVoter.ts) и отправляется один раз,
 * пока табличка остаётся перед камерой. Один и тот же QR не отправляется чаще раза в 10 с.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { capturePlate, scanQr } from './frameCapture';
import { acquirePlateOcr, type PlateOcr } from './ocrEngine';
import { passCodeFromQr } from './passCode';
import { plateCandidateFromOcr } from './plateCandidate';
import { PlateVoter, type VoteOutcome } from './plateVoter';

/** Период кадров (research §5.1). Если OCR медленнее, следующий кадр берётся сразу после него. */
const FRAME_INTERVAL_MS = 300;
const QR_REPEAT_MS = 10_000;

export interface AcceptedPlate {
  plate: string;
  /** Текст OCR последнего кадра — сервер хранит его как raw. */
  raw: string;
  /** 0..1 — как ждёт API. */
  confidence: number;
  /** Цветной снимок номера (data URL) — охраннику для сверки. */
  snapshot: string;
  /** performance.now() первого кадра, в котором появился этот номер. */
  firstSeenAt: number;
}

export type OcrStatus = { kind: 'loading'; progress: number } | { kind: 'ready' } | { kind: 'error' };

export interface WebcamReaderState {
  ocr: OcrStatus;
  /** Текст OCR последнего кадра (как есть) и номер после исправления по формату. */
  lastText: string;
  lastCandidate: string | null;
  outcome: VoteOutcome;
  /** Последние кадры для индикатора голосования: номер или null. */
  votes: ReadonlyArray<string | null>;
  /** Сколько длилось распознавание последнего кадра, мс. */
  frameMs: number | null;
}

export interface WebcamReaderOptions {
  enabled: boolean;
  getVideo: () => HTMLVideoElement | null;
  /** Холст, на котором показываем «что видит распознавание» (ч/б кадр номера). */
  previewRef: RefObject<HTMLCanvasElement | null>;
  onPlate: (plate: AcceptedPlate) => void;
  onPass: (passCode: string) => void;
}

const INITIAL_STATE: WebcamReaderState = {
  ocr: { kind: 'loading', progress: 0 },
  lastText: '',
  lastCandidate: null,
  outcome: { kind: 'none' },
  votes: [],
  frameMs: null,
};

/** Распознаватель OCR на время, пока чтение включено. */
function useOcrLease(enabled: boolean, onStatus: (status: OcrStatus) => void): RefObject<PlateOcr | null> {
  const ocrRef = useRef<PlateOcr | null>(null);
  const statusRef = useRef(onStatus);
  useEffect(() => {
    statusRef.current = onStatus;
  });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let release: (() => void) | null = null;
    acquirePlateOcr((progress) => {
      if (!cancelled) statusRef.current({ kind: 'loading', progress });
    })
      .then((lease) => {
        if (cancelled) {
          lease.release();
          return;
        }
        release = lease.release;
        ocrRef.current = lease.ocr;
        statusRef.current({ kind: 'ready' });
      })
      .catch((error: unknown) => {
        console.error('[gate] распознавание номеров не запустилось', error);
        if (!cancelled) statusRef.current({ kind: 'error' });
      });
    return () => {
      cancelled = true;
      ocrRef.current = null;
      release?.();
    };
  }, [enabled]);
  return ocrRef;
}

export function useWebcamReader({
  enabled,
  getVideo,
  previewRef,
  onPlate,
  onPass,
}: WebcamReaderOptions): WebcamReaderState {
  const [state, setState] = useState<WebcamReaderState>(INITIAL_STATE);
  const ocrRef = useOcrLease(enabled, (ocr) => setState((s) => ({ ...s, ocr })));
  const callbacks = useRef({ onPlate, onPass, getVideo });
  useEffect(() => {
    callbacks.current = { onPlate, onPass, getVideo };
  });

  useEffect(() => {
    if (!enabled) return;
    const voter = new PlateVoter();
    const snapshot = document.createElement('canvas');
    const scratch = document.createElement('canvas');
    let lastQr: { code: string; at: number } | null = null;
    let stopped = false;
    let timer: number | undefined;

    const readQr = (video: HTMLVideoElement): boolean => {
      const code = passCodeFromQr(scanQr(video, scratch) ?? '');
      if (!code) return false;
      const now = performance.now();
      if (lastQr?.code !== code || now - lastQr.at > QR_REPEAT_MS) {
        lastQr = { code, at: now };
        callbacks.current.onPass(code);
      }
      return true;
    };

    const readPlate = async (video: HTMLVideoElement, ocr: PlateOcr, preview: HTMLCanvasElement) => {
      const startedAt = performance.now();
      if (!capturePlate(video, snapshot, preview)) return;
      const { text, confidence } = await ocr.recognize(preview);
      if (stopped) return;
      const candidate = plateCandidateFromOcr(text);
      const outcome = voter.push(candidate && { plate: candidate.plate, confidence, at: startedAt });
      if (outcome.kind === 'accepted') {
        callbacks.current.onPlate({
          plate: outcome.plate,
          raw: text.trim() || outcome.plate,
          confidence: Math.min(1, Math.max(0, outcome.confidence / 100)),
          snapshot: snapshot.toDataURL('image/jpeg', 0.85),
          firstSeenAt: outcome.firstSeenAt,
        });
      }
      setState((s) => ({
        ...s,
        lastText: text.trim(),
        lastCandidate: candidate?.plate ?? null,
        outcome,
        votes: voter.history.map((frame) => frame?.plate ?? null),
        frameMs: Math.round(performance.now() - startedAt),
      }));
    };

    const tick = async () => {
      const video = callbacks.current.getVideo();
      const ocr = ocrRef.current;
      const preview = previewRef.current;
      if (!video) return;
      // QR в кадре — значит, сейчас показывают пропуск, а не номер: OCR на этом кадре не тратим.
      if (readQr(video) || !ocr || !preview) return;
      await readPlate(video, ocr, preview);
    };

    const loop = async () => {
      const startedAt = performance.now();
      try {
        await tick();
      } catch (error) {
        console.error('[gate] ошибка чтения кадра', error);
      }
      if (stopped) return;
      timer = window.setTimeout(
        () => void loop(),
        Math.max(0, FRAME_INTERVAL_MS - (performance.now() - startedAt)),
      );
    };
    void loop();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [enabled, ocrRef, previewRef]);

  return state;
}
