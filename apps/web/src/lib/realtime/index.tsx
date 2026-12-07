/**
 * Живые обновления: подключает вкладку к общему потоку событий SSE своей зоны авторизации
 * (одно соединение на все вкладки и iframe — см. sharedStream.ts) и
 *  - кладёт часы и живой вес в lib/store;
 *  - мгновенно подставляет пришедший визит в уже загруженные данные (экран меняется без ожидания запроса);
 *  - инвалидирует запросы по карте из docs/ARCHITECTURE.md §8 (см. lib/invalidation.ts),
 *    а после перерыва связи — все запросы, потому что события за перерыв потеряны;
 *  - раздаёт события подписчикам useServerEvent() — для тостов, звуков, вспышек.
 */
import {
  endpoints,
  type DashboardSnapshot,
  type ResOf,
  type ServerEvent,
  type ServerEventType,
  type VisitDTO,
} from '@tz/shared';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth';
import { InvalidationBatcher, invalidationFor } from '../invalidation';
import { qk } from '../queryKeys';
import { liveActions } from '../store';
import { browserStreamEnv, SharedEventStream } from './sharedStream';
import { streamKeyFor } from './streamKey';

/** Данные события конкретного типа: EventData<'visit'> → VisitDTO. */
export type EventData<K extends ServerEventType> = Extract<ServerEvent, { type: K }>['data'];

type Listener = (event: ServerEvent) => void;

interface RealtimeBus {
  emit(event: ServerEvent): void;
  subscribe(listener: Listener): () => void;
}

function createBus(): RealtimeBus {
  const listeners = new Set<Listener>();
  return {
    emit(event) {
      for (const listener of listeners) listener(event);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const RealtimeContext = createContext<RealtimeBus | null>(null);

// ───────────────────────── Мгновенная подстановка визита ─────────────────────────

type DriverCurrent = ResOf<typeof endpoints.driverCurrent>;
type VisitDetail = ResOf<typeof endpoints.visitDetail>;

function replaceVisit(list: readonly VisitDTO[], visit: VisitDTO): VisitDTO[] | null {
  const index = list.findIndex((item) => item.id === visit.id);
  if (index < 0) return null;
  const next = [...list];
  next[index] = visit;
  return next;
}

function patchVisit(queryClient: QueryClient, visit: VisitDTO): void {
  queryClient.setQueryData<DashboardSnapshot>(qk.snapshot, (old) => {
    const visits = old ? replaceVisit(old.visits, visit) : null;
    return old && visits ? { ...old, visits } : old;
  });
  queryClient.setQueryData<DriverCurrent>(qk.driver.current, (old) => {
    if (!old) return old;
    if (old.visit?.id === visit.id) return { ...old, visit };
    const upcoming = replaceVisit(old.upcoming, visit);
    return upcoming ? { ...old, upcoming } : old;
  });
  queryClient.setQueryData<VisitDetail>(qk.visit(visit.id), (old) => (old ? { ...old, visit } : old));
}

function applyEvent(queryClient: QueryClient, batcher: InvalidationBatcher, event: ServerEvent): void {
  liveActions.noteFresh();
  switch (event.type) {
    case 'clock':
      liveActions.setClock(event.data);
      break;
    case 'scale':
      liveActions.setScale(event.data);
      break;
    case 'reset':
      liveActions.resetScales();
      break;
    case 'visit':
      patchVisit(queryClient, event.data);
      break;
    default:
      break;
  }
  const plan = invalidationFor(event);
  if (plan === 'all') refetchAll(queryClient, batcher);
  else if (plan.length > 0) batcher.add(plan);
}

/** Устарело всё: сброс демо, смена настроек, перерыв связи. */
function refetchAll(queryClient: QueryClient, batcher: InvalidationBatcher): void {
  batcher.clear();
  void queryClient.invalidateQueries();
}

// ───────────────────────── Провайдер и хуки ─────────────────────────

/**
 * Ставится внутри AuthScope: вкладка подключается к общему потоку с токеном этой зоны
 * (без токена — не подключается). Свой токен нужен, если вкладка станет ведущей.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { audience, token, api } = useAuth();
  const queryClient = useQueryClient();
  const [bus] = useState(createBus);

  useEffect(() => {
    if (!token) {
      liveActions.setConnection('idle');
      return;
    }
    const batcher = new InvalidationBatcher(queryClient);
    const stream = new SharedEventStream(
      {
        key: streamKeyFor(audience, token),
        token,
        onStatus: liveActions.setConnection,
        onEvent: (event) => {
          applyEvent(queryClient, batcher, event);
          bus.emit(event);
        },
        onResync: () => refetchAll(queryClient, batcher),
        // EventSource не сообщает статус ответа. Если токен отвергнут, api() зоны получит 401
        // и сотрёт токен: вкладка выйдет из потока, а ведущим станет вкладка с живым токеном.
        // Другие ошибки проверки (сервер недоступен) ничего не значат — поток переподключится сам.
        onOpenFailed: () => {
          void api(endpoints.me).catch(() => undefined);
        },
      },
      browserStreamEnv(),
    );
    stream.start();
    return () => {
      stream.stop();
      batcher.dispose();
    };
  }, [audience, token, api, queryClient, bus]);

  return <RealtimeContext.Provider value={bus}>{children}</RealtimeContext.Provider>;
}

/**
 * Подписка на события сервера одного типа. Обработчик можно передавать «как есть» —
 * всегда вызывается последняя версия, переподписки при каждом рендере не будет.
 *
 *   useServerEvent('alert', (alert) => toast.warning(t(`alerts.${alert.type}.title`)));
 */
export function useServerEvent<K extends ServerEventType>(type: K, handler: (data: EventData<K>) => void): void {
  const bus = useContext(RealtimeContext);
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });
  useEffect(() => {
    if (!bus) return;
    return bus.subscribe((event) => {
      // Тип совпал — значит и данные этого типа; TypeScript не сопоставляет обобщённый K с членом объединения.
      if (event.type === type) handlerRef.current(event.data as EventData<K>);
    });
  }, [bus, type]);
}
