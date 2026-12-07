/**
 * Вызов на КПП — карточка поверх карты рейса: сверху видна карта с путём от своего места до полосы КПП,
 * снизу — синяя полоса «Вызов на КПП», крупно куда и в какую полосу, кольцо обратного отсчёта
 * и «Свайп — еду на КПП» (случайное касание не подтверждает вызов).
 * Слышно издалека: сигнал, вибрация и голос «Проезжайте к КПП №1» — водитель на стоянке мог отойти
 * поесть (мы сами это разрешили). Повторяем, пока он не ответит (но не бесконечно).
 * Не успевает — тут же «Позвонить диспетчеру».
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { Megaphone, Navigation, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { translate, useLang, useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { PlateBadge } from '@/ui';
import { CALL_VIBRATION, playCallChime, vibrate } from '../lib/alertSound';
import { speak, speechLang, stopSpeaking } from '../lib/speech';
import { tidy } from '../lib/typography';
import { useLanePosition } from '../hooks/useEntrancePlan';
import { useCallDeadline } from '../hooks/useVisitView';
import { driverPaths } from '../routes';
import { CountdownRing } from '../trip/call/CountdownRing';
import { SlideToConfirm } from '../trip/call/SlideToConfirm';
import { useCountdownText } from '../trip/call/useCountdownText';
import { DButton } from '../ui';
import { DispatcherCallButton } from './DispatcherCallButton';

/** Повтор каждые 30 с, не больше 4 раз: дальше это уже шум, а не помощь (и вызов истечёт сам). */
const REPEAT_MS = 30_000;
const MAX_ANNOUNCEMENTS = 4;

export interface CallAlertProps {
  visit: VisitDTO;
  gateId: string | null;
  notifications: readonly DriverNotificationDTO[];
  /** Водитель подтвердил «Еду» (отправка — у вызывающего: сразу или через очередь без связи). */
  onAck: () => void;
  acking: boolean;
  /** Сколько раз «Еду» не отправилось (ошибка сервера): ползунок снова в начале, рядом — кнопка. */
  failures: number;
}

/** Сигнал, вибрация и голос — сразу и каждые 30 с, пока вызов на экране и звук не выключен. */
function useAnnouncement(visit: VisitDTO, gateId: string | null, muted: boolean): void {
  const { lang } = useLang();
  const { gateName } = useBootstrap();
  useEffect(() => {
    if (muted) return;
    let announced = 0;
    const announce = () => {
      announced += 1;
      playCallChime();
      vibrate(CALL_VIBRATION);
      const spoken = speechLang(lang);
      const spokenGate = gateId === null ? '' : gateName(gateId, spoken);
      speak(translate(spoken, 'driver.call.speech', { number: visit.number, gate: spokenGate }), spoken);
    };
    announce();
    const timer = window.setInterval(() => {
      if (announced >= MAX_ANNOUNCEMENTS) window.clearInterval(timer);
      else announce();
    }, REPEAT_MS);
    return () => {
      window.clearInterval(timer);
      stopSpeaking();
    };
  }, [muted, lang, gateId, gateName, visit.number]);
}

/** Вызов застал водителя на другой вкладке — открываем «Рейс»: под карточкой видна карта с путём к КПП. */
function useShowTripMap(): void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== driverPaths.home) navigate(driverPaths.home);
    // Только при появлении вызова: дальше водитель свободен открыть что угодно.
  }, []);
}

/** Диалог вызова модальный: остальное приложение под ним недоступно ни пальцу, ни клавиатуре, ни диктору. */
function useInertApp(): void {
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    root.inert = true;
    return () => {
      root.inert = false;
    };
  }, []);
}

export function CallAlert({ visit, gateId, notifications, onAck, acking, failures }: CallAlertProps) {
  const t = useT();
  const { gateName } = useBootstrap();
  const now = usePlantNow(1_000);
  const countdown = useCountdownText();
  const [muted, setMuted] = useState(false);
  const [needsFallback, setNeedsFallback] = useState(false);
  const titleId = useId();
  const gate = gateId === null ? '' : gateName(gateId);
  const lane = useLanePosition();
  const deadline = useCallDeadline(visit, notifications) ?? now;
  useAnnouncement(visit, gateId, muted);
  useShowTripMap();
  useInertApp();

  // Срок — как его держит сервер (из уведомления о вызове), а не настройка: иначе «Время вышло» раньше времени.
  const calledAt = visit.times.calledAt ?? now;
  const totalMs = Math.max(0, deadline - calledAt);
  const remainingMs = deadline - now;
  const laneLine = lane === null ? t('driver.call.laneNoPosition') : t('driver.call.lane', { lane });
  const failed = failures > 0;

  return createPortal(
    <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-[60] flex flex-col motion-safe:animate-fade-in">
      {/* Сверху — карта рейса с путём к КПП (затемнена, нажатия не пропускает). */}
      <div aria-hidden="true" className="min-h-24 flex-1 bg-[rgb(16_24_40/0.28)]" />
      <div className="mx-auto w-full max-w-xl overflow-hidden rounded-t-2xl bg-surface text-ink shadow-[0_-8px_32px_rgb(16_24_40/0.3)] motion-safe:animate-slide-up">
        <div className="flex h-14 items-center gap-3 bg-primary px-4 text-[color:var(--d-on-primary)]">
          <Megaphone aria-hidden="true" className="size-6 shrink-0" />
          <p className="d-heading flex-1">{t('driver.call.label')}</p>
          <button
            type="button"
            aria-pressed={muted}
            onClick={() => setMuted((value) => !value)}
            className="d-caption inline-flex min-h-12 items-center gap-2 rounded-[10px] px-2 font-semibold transition-colors hover:bg-black/10 [&_svg]:size-5"
          >
            {muted ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
            {muted ? t('driver.call.unmute') : t('driver.call.mute')}
          </button>
        </div>
        <div className="flex items-center gap-4 px-4 pt-5">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 id={titleId} className="d-status hyphens-auto [overflow-wrap:anywhere]">
              {tidy(t('driver.call.title', { gate }))}
            </h2>
            <p className="text-lg font-semibold leading-6">{tidy(laneLine)}</p>
            <PlateBadge plate={visit.plate} size="md" className="self-start" />
          </div>
          <CountdownRing remainingMs={remainingMs} totalMs={totalMs} text={countdown(remainingMs)} />
        </div>
        {remainingMs <= 0 && <p className="d-caption px-4 pt-3 font-medium text-warning-ink">{t('driver.call.overHint')}</p>}
        <div className="flex flex-col gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
          {failed && (
            <p role="alert" className="d-caption text-center font-semibold text-danger-ink">
              {t('driver.call.ackFailed')}
            </p>
          )}
          {/* После ошибки — новый ползунок с начала (key): прежний остался бы «уехавшим» до конца. */}
          <SlideToConfirm
            key={failures}
            label={t('driver.call.slide')}
            ariaLabel={t('driver.call.slideAria')}
            disabled={acking}
            onConfirm={onAck}
            onTapWithoutSlide={() => setNeedsFallback(true)}
            autoFocus
          />
          {(needsFallback || failed) && (
            <DButton block variant="secondary" size="regular" icon={<Navigation />} loading={acking} disabled={acking} onClick={onAck}>
              {t('driver.call.ackButton')}
            </DButton>
          )}
          {/* Не успевает (отошёл поесть, как мы и разрешили) — звонок диспетчеру, а не ложное «Еду». */}
          <DispatcherCallButton />
        </div>
      </div>
    </div>,
    document.body,
  );
}
