/**
 * Выбор ведущего участника общего потока событий (см. sharedStream.ts): поток SSE открывает
 * только ведущий, остальные вкладки и iframe получают события от него по BroadcastChannel.
 *
 * Два способа:
 *  - Web Locks (navigator.locks) — основной. Ведущий тот, кто держит замок; закрылась или упала
 *    его вкладка — браузер сам отдаёт замок следующему в очереди, без таймаутов.
 *  - Пульс по BroadcastChannel — запасной: Web Locks есть только в «безопасном контексте»
 *    (https или localhost), а телефоны жюри открывают приложение по http://<IP ноутбука>.
 *    Ведущий шлёт пульс; при тишине ведущим объявляет себя другой участник.
 */
import { z } from 'zod';
import type { ChannelPort, OpenChannel } from './channel';

export interface ElectionHandlers {
  /** Участник стал ведущим — пора открывать поток. */
  onElected(): void;
  /** Ведущим стал другой участник (перехват или конфликт двух ведущих) — свой поток закрыть. */
  onDeposed(): void;
}

export interface LeaderElection {
  /** Встать в очередь на лидерство. */
  start(): void;
  /** Выйти из выборов и отпустить лидерство (размонтирование, смена токена). */
  stop(): void;
  /** Забрать лидерство у ведущего, который перестал пересылать события (например, вкладку заморозил браузер). */
  takeOver(): void;
}

// ───────────────────────── Web Locks ─────────────────────────

/** Та часть navigator.locks, которая нужна выборам (в тестах — подделка). */
export interface LockRequester {
  request(name: string, options: LockOptions, callback: () => Promise<void> | undefined): Promise<unknown>;
}

export class LockElection implements LeaderElection {
  private active = false;
  /** Номер актуального запроса замка: ответы на отменённые запросы игнорируются. */
  private generation = 0;
  private waiting: AbortController | null = null;
  private release: (() => void) | null = null;

  constructor(
    private readonly locks: LockRequester,
    private readonly name: string,
    private readonly handlers: ElectionHandlers,
  ) {}

  start(): void {
    if (this.active) return;
    this.active = true;
    this.request(false);
  }

  stop(): void {
    this.active = false;
    this.cancelRequest();
    this.release?.();
    this.release = null;
  }

  takeOver(): void {
    if (!this.active || this.release !== null) return;
    this.cancelRequest();
    this.request(true);
  }

  private request(steal: boolean): void {
    const generation = ++this.generation;
    // steal нельзя сочетать с signal: такой запрос исполняется сразу, отменять его незачем.
    const controller = steal ? null : new AbortController();
    this.waiting = controller;
    const options: LockOptions = controller ? { signal: controller.signal } : { steal: true };
    let held = false;

    const onGranted = (): Promise<void> | undefined => {
      // Запрос уже отменён (stop/takeOver), а замок выдан в ту же минуту — сразу отпускаем.
      if (generation !== this.generation) return undefined;
      held = true;
      this.waiting = null;
      return new Promise<void>((resolve) => {
        this.release = resolve;
        this.handlers.onElected();
      });
    };

    this.locks.request(this.name, options, onGranted).catch((error: unknown) => {
      if (generation !== this.generation) return; // отменили сами
      if (held) {
        // Замок перехватил другой участник (steal) — уступаем и снова встаём в очередь.
        this.release = null;
        this.handlers.onDeposed();
        if (this.active) this.request(false);
        return;
      }
      console.warn('[realtime] не удалось встать в очередь за потоком событий', error);
    });
  }

  private cancelRequest(): void {
    this.generation += 1;
    this.waiting?.abort();
    this.waiting = null;
  }
}

// ───────────────────────── Пульс по BroadcastChannel ─────────────────────────

/** Ведущий шлёт пульс так часто; в фоновой вкладке браузер растягивает таймеры до 1 с. */
const HEARTBEAT_MS = 500;
/** Тишина дольше этого — ведущего нет. Больше двух фоновых интервалов, чтобы не терять ведущего зря. */
export const LEADER_TIMEOUT_MS = 2_500;
/** Новый участник ждёт отклика ведущего на «кто здесь?» столько, прежде чем выдвинуться сам. */
const DISCOVERY_MS = 400;
/**
 * Кандидат выжидает столько, прежде чем открыть поток: если одновременно выдвинулись двое
 * (вкладки /split и её iframe грузятся разом), проигравший уступит до того, как откроет соединение.
 */
const CANDIDACY_MS = 200;
/** Разброс после ухода ведущего, чтобы последователи не выдвигались все разом. */
const RESIGN_JITTER_MS = 300;
const TICK_MS = 250;

const HeartbeatMessage = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('probe'), from: z.string() }),
  z.object({ kind: z.literal('heartbeat'), from: z.string(), term: z.number() }),
  z.object({ kind: z.literal('resign'), from: z.string(), term: z.number() }),
]);
type HeartbeatMessage = z.infer<typeof HeartbeatMessage>;

export interface HeartbeatElectionOptions {
  openChannel: OpenChannel;
  name: string;
  handlers: ElectionHandlers;
  /** Уникальный id участника: при равном сроке полномочий побеждает меньший. */
  id: string;
  /** Откуда слушать pagehide (window): закрываемая вкладка-ведущий сразу передаёт полномочия. */
  page?: EventTarget | null;
  random?: () => number;
}

type HeartbeatRole = 'idle' | 'follower' | 'candidate' | 'leader';

/**
 * Срок полномочий (term) растёт с каждым выдвижением. Кандидат или ведущий, услышавший пульс
 * с бо́льшим сроком (или с тем же сроком и меньшим id), уступает. Так одновременные выдвижения
 * и «размороженная» фоновая вкладка сходятся к одному ведущему за один пульс.
 */
export class HeartbeatElection implements LeaderElection {
  private role: HeartbeatRole = 'idle';
  private term = 0;
  private leaderId: string | null = null;
  /** Ушедший ведущий: его запоздалый пульс (тем же сроком) не должен отменить выборы. */
  private resigned: { from: string; term: number } | null = null;
  /** Когда последователь выдвинется сам, если до тех пор не услышит пульс. */
  private deadline = 0;
  /** Когда кандидат станет ведущим, если никто не перебьёт. */
  private confirmAt = 0;
  private lastSentAt = 0;
  private channel: ChannelPort | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private readonly random: () => number;

  constructor(private readonly options: HeartbeatElectionOptions) {
    this.random = options.random ?? Math.random;
  }

  start(): void {
    if (this.role !== 'idle') return;
    this.role = 'follower';
    this.channel = this.options.openChannel(this.options.name, (raw) => this.handleMessage(raw));
    this.deadline = Date.now() + DISCOVERY_MS;
    this.post({ kind: 'probe', from: this.options.id });
    this.ticker = setInterval(this.tick, TICK_MS);
    this.options.page?.addEventListener('pagehide', this.handlePageHide);
  }

  stop(): void {
    if (this.role === 'idle') return;
    this.resign();
    this.role = 'idle';
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
    this.channel?.close();
    this.channel = null;
    this.options.page?.removeEventListener('pagehide', this.handlePageHide);
  }

  takeOver(): void {
    if (this.role === 'follower') this.nominate();
  }

  private get claimsLeadership(): boolean {
    return this.role === 'candidate' || this.role === 'leader';
  }

  private readonly tick = (): void => {
    const now = Date.now();
    if (this.role === 'follower' && now >= this.deadline) {
      this.nominate();
      return;
    }
    if (this.role === 'candidate' && now >= this.confirmAt) {
      this.role = 'leader';
      this.options.handlers.onElected();
    }
    if (this.claimsLeadership && now - this.lastSentAt >= HEARTBEAT_MS) this.sendHeartbeat();
  };

  private nominate(): void {
    this.term += 1;
    this.role = 'candidate';
    this.leaderId = this.options.id;
    this.confirmAt = Date.now() + CANDIDACY_MS;
    this.sendHeartbeat();
  }

  private sendHeartbeat(): void {
    this.lastSentAt = Date.now();
    this.post({ kind: 'heartbeat', from: this.options.id, term: this.term });
  }

  private resign(): void {
    if (this.claimsLeadership) this.post({ kind: 'resign', from: this.options.id, term: this.term });
  }

  private handleMessage(raw: unknown): void {
    if (this.role === 'idle') return;
    const parsed = HeartbeatMessage.safeParse(raw);
    if (!parsed.success || parsed.data.from === this.options.id) return;
    const message = parsed.data;
    switch (message.kind) {
      case 'probe':
        if (this.claimsLeadership) this.sendHeartbeat();
        return;
      case 'heartbeat':
        this.handleHeartbeat(message.from, message.term);
        return;
      case 'resign':
        this.handleResign(message.from, message.term);
        return;
    }
  }

  private handleHeartbeat(from: string, term: number): void {
    if (this.claimsLeadership) {
      const outranked = term > this.term || (term === this.term && from < this.options.id);
      if (!outranked) {
        this.sendHeartbeat(); // пусть соперник услышит нас и уступит
        return;
      }
      const wasLeader = this.role === 'leader';
      this.role = 'follower';
      if (wasLeader) this.options.handlers.onDeposed();
    }
    const resigned = this.resigned;
    if (resigned && from === resigned.from && term <= resigned.term) return;
    if (term >= this.term) {
      this.term = term;
      this.leaderId = from;
    }
    this.deadline = Date.now() + LEADER_TIMEOUT_MS;
  }

  private handleResign(from: string, term: number): void {
    this.resigned = { from, term };
    if (this.role !== 'follower' || from !== this.leaderId) return;
    this.leaderId = null;
    this.deadline = Math.min(this.deadline, Date.now() + this.random() * RESIGN_JITTER_MS);
  }

  /**
   * Вкладка закрывается: последователи начнут выборы сразу, не дожидаясь тишины. Если страница
   * всё-таки вернётся (bfcache), её старый срок перебьёт новый ведущий, и она уступит.
   */
  private readonly handlePageHide = (): void => {
    this.resign();
  };

  private post(message: HeartbeatMessage): void {
    this.channel?.post(message);
  }
}
