/**
 * Какой рейс открыт в боковой карточке. Хранится в адресе (?visit=<id>):
 * другие экраны могут сослаться на /dispatcher?visit=<id>, а обновление страницы не закрывает карточку.
 *
 * Функция «открыть» раздаётся через контекст и не меняется между рендерами — сотня чипов и маркеров
 * не перерисовывается при каждом открытии карточки.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

export const VISIT_PARAM = 'visit';

interface VisitDrawerControls {
  open(visitId: string): void;
  close(): void;
}

const VisitDrawerContext = createContext<VisitDrawerControls | null>(null);

export function VisitDrawerProvider({ children }: { children: ReactNode }) {
  const [, setSearchParams] = useSearchParams();
  const setRef = useRef(setSearchParams);
  useEffect(() => {
    setRef.current = setSearchParams;
  });

  const update = useCallback((visitId: string | null) => {
    setRef.current(
      (current) => {
        const next = new URLSearchParams(current);
        if (visitId === null) next.delete(VISIT_PARAM);
        else next.set(VISIT_PARAM, visitId);
        return next;
      },
      { replace: true },
    );
  }, []);

  const controls = useMemo(
    (): VisitDrawerControls => ({ open: (visitId) => update(visitId), close: () => update(null) }),
    [update],
  );
  return <VisitDrawerContext.Provider value={controls}>{children}</VisitDrawerContext.Provider>;
}

function useControls(): VisitDrawerControls {
  const controls = useContext(VisitDrawerContext);
  if (!controls) throw new Error('Карточка рейса используется вне <VisitDrawerProvider>');
  return controls;
}

/** Открыть карточку рейса. */
export function useOpenVisit(): (visitId: string) => void {
  return useControls().open;
}

export function useCloseVisit(): () => void {
  return useControls().close;
}

/** id открытого рейса — только для самой карточки (подписка на адрес). */
export function useOpenedVisitId(): string | null {
  const [searchParams] = useSearchParams();
  return searchParams.get(VISIT_PARAM);
}
