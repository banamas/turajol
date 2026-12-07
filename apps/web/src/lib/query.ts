/**
 * TanStack Query: настройки клиента и обёртки над API зоны авторизации.
 *
 *   const snapshot = useApiQuery(qk.snapshot, (api, signal) => api(endpoints.snapshot, { signal }));
 *   const depart = useApiMutation((api, id: string) => api(endpoints.driverDepart, { params: { id } }), {
 *     invalidate: [qk.driver.current],
 *   });
 */
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { isApiError, type ApiCaller, type ApiError } from './api';
import { useApi } from './auth';
import { useErrorMessage } from './errors';
import { toast } from './toast';

const MAX_RETRIES = 3;

/** 4xx и отмену не повторяем: ошибка в данных/правах повтором не лечится. Сеть и 5xx — до трёх раз. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && (error.isClientError || error.code === 'aborted')) return false;
  return failureCount < MAX_RETRIES;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 15_000),
        refetchOnWindowFocus: true,
        // Запрос уходит даже при navigator.onLine === false: ответить может офлайн-кеш сервис-воркера,
        // а «нет интернета» на заводе не значит «нет локального сервера».
        networkMode: 'offlineFirst',
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export type ApiQueryOptions<TQueryFnData, TData> = Omit<
  UseQueryOptions<TQueryFnData, ApiError, TData>,
  'queryKey' | 'queryFn'
>;

/** Запрос с токеном текущей зоны авторизации. fetcher получает api и сигнал отмены. */
export function useApiQuery<TQueryFnData, TData = TQueryFnData>(
  key: QueryKey,
  fetcher: (api: ApiCaller, signal: AbortSignal) => Promise<TQueryFnData>,
  options?: ApiQueryOptions<TQueryFnData, TData>,
): UseQueryResult<TData, ApiError> {
  const api = useApi();
  return useQuery({ ...options, queryKey: key, queryFn: ({ signal }) => fetcher(api, signal) });
}

export type ApiMutationOptions<TResult, TVariables> = Omit<
  UseMutationOptions<TResult, ApiError, TVariables>,
  'mutationFn'
> & {
  /** Какие запросы обновить после успеха (мутация завершится, когда данные уже свежие). */
  invalidate?: readonly QueryKey[];
  /** Показывать тост с понятным текстом ошибки. По умолчанию — да. */
  errorToast?: boolean;
};

export function useApiMutation<TVariables = void, TResult = unknown>(
  mutate: (api: ApiCaller, variables: TVariables) => Promise<TResult>,
  options: ApiMutationOptions<TResult, TVariables> = {},
): UseMutationResult<TResult, ApiError, TVariables> {
  const api = useApi();
  const queryClient = useQueryClient();
  const describeError = useErrorMessage();
  const { invalidate = [], errorToast = true, onSuccess, onError, ...rest } = options;

  return useMutation({
    ...rest,
    mutationFn: (variables) => mutate(api, variables),
    onSuccess: async (...args) => {
      await Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      return onSuccess?.(...args);
    },
    onError: (...args) => {
      if (errorToast) toast.error(describeError(args[0]));
      return onError?.(...args);
    },
  });
}
