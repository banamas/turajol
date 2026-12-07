/**
 * Данные и действия поста КПП: состояние ворот, ожидаемые машины, журнал чтений, шлагбаум.
 * События сервера (`gate`, `plate_read`) подставляются в кеш сразу — шлагбаум и новое чтение
 * появляются на экране без ожидания перезапроса.
 */
import { endpoints, type GateStateDTO, type PlateReadDTO, type ResOf } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useServerEvent } from '@/lib/realtime';
import { linkReadToWalkIn, type WalkInResult } from './walkIn';

export type GateData = ResOf<typeof endpoints.gateState>;
export type GateReadResult = ResOf<typeof endpoints.gatePlateRead>;

/** Сколько чтений держим в журнале на экране. */
const RECENT_READS_LIMIT = 30;

/** Пост КПП: ?gate=<id> в адресе или первый пост завода. */
export function useGateId(): string | null {
  const [params] = useSearchParams();
  const { gates } = useBootstrap();
  const requested = params.get('gate');
  return gates.find((gate) => gate.id === requested)?.id ?? gates[0]?.id ?? null;
}

function withRead(data: GateData, read: PlateReadDTO): GateData {
  const recentReads = [read, ...data.recentReads.filter((item) => item.id !== read.id)].slice(
    0,
    RECENT_READS_LIMIT,
  );
  const isNewest = !data.state.lastRead || read.at >= data.state.lastRead.at;
  return { ...data, recentReads, state: isNewest ? { ...data.state, lastRead: read } : data.state };
}

export function useGateState(gateId: string) {
  const queryClient = useQueryClient();
  const key = qk.gate(gateId);
  const query = useApiQuery(
    key,
    (api, signal) => api(endpoints.gateState, { params: { id: gateId }, signal }),
    {
      // Подстраховка на случай потерянного события: список ожидаемых меняется со временем.
      refetchInterval: 20_000,
    },
  );

  useServerEvent('gate', (state: GateStateDTO) => {
    if (state.gateId !== gateId) return;
    queryClient.setQueryData<GateData>(key, (old) => (old ? { ...old, state } : old));
  });
  useServerEvent('plate_read', (read) => {
    if (read.gateId !== gateId) return;
    queryClient.setQueryData<GateData>(key, (old) => (old ? withRead(old, read) : old));
  });

  return query;
}

/**
 * Результат собственного запроса применяем к кешу сразу, не дожидаясь события сервера,
 * и сообщаем экрану (решение по чтению, запись визита).
 */
function useReadResultHandler(gateId: string, onResult: (result: GateReadResult) => void) {
  const queryClient = useQueryClient();
  return (result: GateReadResult) => {
    queryClient.setQueryData<GateData>(qk.gate(gateId), (old) => (old ? withRead(old, result.read) : old));
    onResult(result);
  };
}

export interface PlateReadInput {
  raw: string;
  confidence: number;
  source: 'webcam' | 'manual';
}

export interface WalkInInput {
  plate: string;
  phone: string;
  driverName: string;
  materialId: string;
  supplierId: string | null;
  /** Чтение, по которому оформляем машину; null — машину оформляют без чтения камеры. */
  readId: string | null;
}

export function useGateActions(gateId: string, onResult: (result: GateReadResult) => void) {
  const handleResult = useReadResultHandler(gateId, onResult);
  const invalidate = [qk.gate(gateId)];

  const sendPlate = useApiMutation(
    (api, input: PlateReadInput) =>
      api(endpoints.gatePlateRead, {
        params: { id: gateId },
        body: { ...input, cameraId: input.source === 'webcam' ? 'webcam' : undefined },
      }),
    { invalidate, onSuccess: handleResult },
  );

  const sendPass = useApiMutation(
    (api, passCode: string) => api(endpoints.gatePass, { params: { id: gateId }, body: { passCode } }),
    { invalidate, onSuccess: handleResult },
  );

  const confirm = useApiMutation(
    (api, input: { readId: string; visitId: string | null; action: 'open' | 'deny' }) =>
      api(endpoints.gateConfirm, { params: { id: gateId }, body: input }),
    { invalidate, onSuccess: handleResult },
  );

  const barrier = useApiMutation(
    (api, action: 'open' | 'close') =>
      api(endpoints.gateBarrier, { params: { id: gateId }, body: { action } }),
    { invalidate },
  );

  /**
   * Машина без записи (PRODUCT.md S-04): создаём визит «без записи» — сервер сразу ставит его на КПП
   * и открывает шлагбаум. Если было чтение камеры — подтверждаем его, чтобы чтение связалось с визитом;
   * иначе дублируем команду шлагбауму этого поста (сервер оформляет без записи на основной КПП).
   * Конфликт при подтверждении (машина уже пропущена) — не ошибка: см. linkReadToWalkIn.
   */
  const walkIn = useApiMutation(
    async (api, input: WalkInInput): Promise<WalkInResult> => {
      const visit = await api(endpoints.visitCreate, {
        body: {
          plate: input.plate,
          phone: input.phone,
          driverName: input.driverName,
          materialId: input.materialId,
          supplierId: input.supplierId,
          waybillId: null,
          slotStart: null,
          channel: 'walk_in',
        },
      });
      if (!input.readId) {
        await api(endpoints.gateBarrier, { params: { id: gateId }, body: { action: 'open' } });
        return { visit, linkError: null };
      }
      return { visit, linkError: await linkReadToWalkIn(api, gateId, input.readId, visit.id) };
    },
    { invalidate },
  );

  return { sendPlate, sendPass, confirm, barrier, walkIn };
}

export type GateActions = ReturnType<typeof useGateActions>;
